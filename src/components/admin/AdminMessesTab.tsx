import React, { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  AlertCircle,
  AlertTriangle,
  BadgeCheck,
  Building2,
  ChevronLeft,
  ChevronRight,
  Download,
  Loader2,
  RefreshCw,
  Search,
} from 'lucide-react';
import { DangerConfirmModal } from './DangerConfirmModal';
import { AdminMess360Drawer } from './AdminMess360Drawer';
import { usePreferences } from '../../contexts/PreferencesContext';
import { useToast } from '../../contexts/ToastContext';
import {
  maskEmailForDisplay,
  type PlatformAdminRole,
} from '../../lib/adminConfig';
import {
  buildMessesCsv,
  classifyMessStatus,
  getMessStatusBadgeClass,
  getMessStatusLabel,
  type MessLifecycleBucket,
} from '../../lib/adminIntelligenceEngine';
import { canPerformManagerAdminAction } from '../../lib/adminEngine';
import {
  fetchAllAdminUsersAndMesses,
  setMessDeactivated,
  transferMessManager,
  type AdminMessSummary,
  type AdminUserSummary,
} from '../../lib/adminService';
import type { Mess360Data } from '../../lib/admin360Service';
import { getSafeUiErrorMessage } from '../../lib/authErrors';
import { getTodayDhakaYMD } from '../../lib/dateUtils';
import { formatMessShortId, normalizeCanonicalArea } from '../../lib/areaDiscoveryEngine';

interface AdminMessesTabProps {
  actorUid: string;
  actorEmail: string;
  adminRole: PlatformAdminRole;
  initialSelectedMessId?: string | null;
  onClearInitialSelection?: () => void;
  onBroadcastMess?: (mess: AdminMessSummary) => void;
}

const PAGE_SIZE = 15;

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

function computeMessHealthScore(m: AdminMessSummary): {
  score: number;
  bucket: 'healthy' | 'watch' | 'risk';
  className: string;
} {
  const status = m.activityStatus ?? classifyMessStatus(m);
  let score = 60;
  if (status === 'active') score += 15;
  else if (status === 'slow') score += 5;
  else if (status === 'at_risk') score -= 20;
  else if (status === 'inactive_90') score -= 35;
  else if (status === 'closed' || status === 'deactivated') score -= 45;

  if (m.verified) score += 10;
  if (m.memberCount >= 6) score += 15;
  else if (m.memberCount >= 3) score += 10;
  else if (m.memberCount === 0) score -= 10;

  for (const flag of m.healthFlags ?? []) {
    score -= flag.severity === 'danger' ? 10 : 5;
  }

  const clamped = Math.max(0, Math.min(100, score));
  if (clamped >= 75) {
    return {
      score: clamped,
      bucket: 'healthy',
      className:
        'bg-[#EAF4EE] dark:bg-[#1B2C24] text-[#0B5D3B] dark:text-[#6EE7B7]',
    };
  }
  if (clamped >= 45) {
    return {
      score: clamped,
      bucket: 'watch',
      className:
        'bg-[#FEF3C7] dark:bg-[#33270E] text-[#92400E] dark:text-[#FCD34D]',
    };
  }
  return {
    score: clamped,
    bucket: 'risk',
    className:
      'bg-[#FEF2F2] dark:bg-[#3A1616] text-[#DC2626] dark:text-[#FCA5A5]',
  };
}

export const AdminMessesTab: React.FC<AdminMessesTabProps> = ({
  actorUid,
  actorEmail,
  adminRole,
  initialSelectedMessId,
  onClearInitialSelection,
  onBroadcastMess,
}) => {
  const { lang } = usePreferences();
  const bn = lang !== 'en';
  const { showToast } = useToast();
  const navigate = useNavigate();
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
  const [verifiedOnly, setVerifiedOnly] = useState(false);
  const [healthFilter, setHealthFilter] = useState<
    'all' | 'healthy' | 'watch' | 'risk'
  >('all');
  const [duplicatesOnly, setDuplicatesOnly] = useState(false);
  const [sortBy, setSortBy] = useState<
    'created' | 'members' | 'activity' | 'health'
  >('created');
  const [page, setPage] = useState(1);

  // Mess 360 Drawer state
  const [selectedMess, setSelectedMess] = useState<AdminMessSummary | null>(
    null
  );
  const [detail, setDetail] = useState<Mess360Data | null>(null);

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

  const openMessDetail = (messObj: AdminMessSummary) => {
    setSelectedMess(messObj);
  };

  useEffect(() => {
    if (!initialSelectedMessId || loading || messes.length === 0) return;
    const found = messes.find((m) => m.id === initialSelectedMessId);
    if (found) {
      openMessDetail(found);
    }
    onClearInitialSelection?.();
  }, [initialSelectedMessId, loading, messes]);

  const areaOptions = useMemo(() => {
    const set = new Set<string>();
    for (const m of messes) {
      const area = normalizeCanonicalArea(m.area, lang, '');
      if (area) set.add(area);
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [messes, lang]);

  const duplicateNameCounts = useMemo(() => {
    const counts = new Map<string, number>();
    for (const m of messes) {
      const key = m.name.trim().toLowerCase();
      if (!key) continue;
      counts.set(key, (counts.get(key) ?? 0) + 1);
    }
    return counts;
  }, [messes]);

  const duplicateGroupCount = useMemo(() => {
    let groups = 0;
    duplicateNameCounts.forEach((c) => {
      if (c > 1) groups += 1;
    });
    return groups;
  }, [duplicateNameCounts]);

  const messKpis = useMemo(() => {
    let active = 0;
    let atRisk = 0;
    let verified = 0;
    let totalMembers = 0;
    let totalVacant = 0;
    for (const m of messes) {
      const bucket = m.activityStatus ?? classifyMessStatus(m);
      if (bucket === 'active') active += 1;
      if (bucket === 'at_risk' || bucket === 'inactive_90') atRisk += 1;
      if (m.verified) verified += 1;
      totalMembers += m.memberCount || 0;
      totalVacant += m.vacantSeats ?? 0;
    }
    return { total: messes.length, active, atRisk, verified, totalMembers, totalVacant };
  }, [messes]);

  const filteredMesses = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = messes.filter((m) => {
      const bucket = m.activityStatus ?? classifyMessStatus(m);
      if (statusFilter !== 'all' && bucket !== statusFilter) return false;
      if (verifiedOnly && !m.verified) return false;
      if (healthFilter !== 'all' && computeMessHealthScore(m).bucket !== healthFilter) {
        return false;
      }
      if (duplicatesOnly) {
        const key = m.name.trim().toLowerCase();
        if ((duplicateNameCounts.get(key) ?? 0) < 2) return false;
      }
      const canonArea = normalizeCanonicalArea(m.area, lang, '');
      if (areaFilter !== 'all' && canonArea !== areaFilter) return false;
      if (!q) return true;
      return (
        m.name.toLowerCase().includes(q) ||
        m.id.toLowerCase().includes(q) ||
        m.area.toLowerCase().includes(q) ||
        canonArea.toLowerCase().includes(q) ||
        m.managerName.toLowerCase().includes(q) ||
        m.managerEmail.toLowerCase().includes(q)
      );
    });

    list.sort((a, b) => {
      if (sortBy === 'members') return b.memberCount - a.memberCount;
      if (sortBy === 'health') {
        return computeMessHealthScore(b).score - computeMessHealthScore(a).score;
      }
      if (sortBy === 'activity') {
        return (b.lastActivityAtMs ?? 0) - (a.lastActivityAtMs ?? 0);
      }
      return (b.createdAtMs ?? 0) - (a.createdAtMs ?? 0);
    });
    return list;
  }, [
    messes,
    search,
    areaFilter,
    statusFilter,
    verifiedOnly,
    healthFilter,
    duplicatesOnly,
    duplicateNameCounts,
    sortBy,
    lang,
  ]);

  const totalPages = Math.max(1, Math.ceil(filteredMesses.length / PAGE_SIZE));
  const safePage = Math.min(page, totalPages);
  const pageItems = filteredMesses.slice(
    (safePage - 1) * PAGE_SIZE,
    safePage * PAGE_SIZE
  );

  useEffect(() => {
    setPage(1);
  }, [search, areaFilter, statusFilter, verifiedOnly, healthFilter, duplicatesOnly, sortBy]);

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
        const health = computeMessHealthScore(m);
        const canonArea = normalizeCanonicalArea(m.area, lang, '');
        const flags = [
          `Health ${health.score}/100`,
          ...(m.verified ? ['Verified'] : []),
          ...(m.healthFlags ?? []).map((f) => (bn ? f.bn : f.en)),
        ].join('; ');
        return {
          name: `${m.name} (${formatMessShortId(m.id)})`,
          area: canonArea || m.area || '',
          managerName: m.managerName,
          managerEmailMasked: maskEmailForDisplay(m.managerEmail),
          memberCount: m.memberCount,
          createdDate: formatMsDate(m.createdAtMs, lang),
          lastActivityDate: formatMsDate(m.lastActivityAtMs, lang),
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

  const executeStatusToggle = async (reasonValue: string) => {
    if (!detail || !canAct || statusSaving) return;
    const targetDeactivate = !detail.mess.deactivated;
    if (targetDeactivate && reasonValue.trim().length < 3) {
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
        reason: reasonValue.trim(),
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
      setSelectedMess(updatedMess);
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

  const handleConfirmStatusToggle = async (e: React.FormEvent) => {
    e.preventDefault();
    await executeStatusToggle(statusReason);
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
      setSelectedMess({ ...detail.mess });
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

  const lifecycleOptions: Array<'all' | MessLifecycleBucket> = [
    'all',
    'active',
    'slow',
    'at_risk',
    'inactive_90',
    'closed',
    'deactivated',
  ];

  return (
    <div className="space-y-5 font-bangla">
      {/* Editorial Hero Header matching Dashboard */}
      <section className="rounded-3xl bg-gradient-to-br from-[#0B5D3B] via-[#0B5D3B] to-[#063D27] text-white p-5 sm:p-6 shadow-md">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
          <div className="min-w-0">
            <h2 className="text-xl sm:text-2xl font-bold tracking-tight leading-snug">
              {bn ? 'মেস ডিরেক্টরি ও হেলথ' : 'Mess Directory & Health'}
            </h2>
            <p className="text-xs sm:text-sm text-white/80 mt-1 leading-relaxed">
              {bn
                ? `দেখানো হচ্ছে ${filteredMesses.length}টি মেস (সর্বমোট ${messes.length}টি) · অ্যাপ ও অফলাইন সদস্য সমন্বিত হিসাব`
                : `Showing ${filteredMesses.length} of ${messes.length} messes · App & offline members reconciled`}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={handleExportCsv}
              disabled={loading || filteredMesses.length === 0}
              className="min-h-[42px] px-4 rounded-xl bg-[#F97316] hover:bg-[#EA650D] text-white text-xs sm:text-sm font-bold inline-flex items-center gap-1.5 disabled:opacity-50 whitespace-nowrap cursor-pointer transition-colors"
            >
              <Download className="w-4 h-4 shrink-0" />
              <span>{bn ? 'CSV এক্সপোর্ট' : 'Export CSV'}</span>
            </button>

            <button
              type="button"
              onClick={() => void loadMesses()}
              disabled={loading}
              className="min-h-[42px] px-3.5 rounded-xl bg-white/12 hover:bg-white/20 border border-white/15 text-xs sm:text-sm font-semibold text-white inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer disabled:opacity-60 transition-colors"
            >
              <RefreshCw
                className={`w-4 h-4 shrink-0 ${loading ? 'animate-spin' : ''}`}
              />
              <span>{bn ? 'রিফ্রেশ' : 'Refresh'}</span>
            </button>
          </div>
        </div>
      </section>

      {/* KPI Summary Cards */}
      <div className="grid grid-cols-2 xl:grid-cols-4 gap-3 sm:gap-4">
        <button
          type="button"
          onClick={() => {
            setStatusFilter('all');
            setVerifiedOnly(false);
          }}
          className="rounded-2xl bg-white dark:bg-[#13201A] border border-[#E3E9E4] dark:border-[#24372E] shadow-soft p-4 text-left hover:border-[#0B5D3B]/40 transition-all cursor-pointer"
        >
          <p className="text-xs font-semibold text-[#55695E] dark:text-[#9BB0A3]">
            {bn ? 'মোট নিবন্ধিত মেস' : 'Total Messes'}
          </p>
          <p className="text-2xl sm:text-3xl font-extrabold text-[#14201A] dark:text-[#ECF3EE] tabular-nums mt-1 leading-none">
            {messKpis.total}
          </p>
          <p className="text-[11px] text-[#6B7F74] dark:text-[#869B8F] mt-2 tabular-nums">
            {bn ? `${messKpis.verified}টি ভেরিফায়েড ব্যাজযুক্ত` : `${messKpis.verified} verified live`}
          </p>
        </button>

        <button
          type="button"
          onClick={() => setStatusFilter(statusFilter === 'active' ? 'all' : 'active')}
          className={`rounded-2xl border shadow-soft p-4 text-left transition-all cursor-pointer ${
            statusFilter === 'active'
              ? 'bg-[#EAF4EE] dark:bg-[#1B2C24] border-[#0B5D3B]'
              : 'bg-white dark:bg-[#13201A] border-[#E3E9E4] dark:border-[#24372E] hover:border-[#0B5D3B]/40'
          }`}
        >
          <p className="text-xs font-semibold text-[#0B5D3B] dark:text-[#6EE7B7]">
            {bn ? 'সক্রিয় মেস' : 'Active Messes'}
          </p>
          <p className="text-2xl sm:text-3xl font-extrabold text-[#063D27] dark:text-[#A7F3D0] tabular-nums mt-1 leading-none">
            {messKpis.active}
          </p>
          <p className="text-[11px] text-[#55695E] dark:text-[#9BB0A3] mt-2 tabular-nums">
            {messKpis.total > 0
              ? `${Math.round((messKpis.active / messKpis.total) * 100)}% ${bn ? 'সক্রিয় হার' : 'active rate'}`
              : '—'}
          </p>
        </button>

        <button
          type="button"
          onClick={() => setStatusFilter(statusFilter === 'at_risk' ? 'all' : 'at_risk')}
          className={`rounded-2xl border shadow-soft p-4 text-left transition-all cursor-pointer ${
            statusFilter === 'at_risk'
              ? 'bg-[#FFF7ED] dark:bg-[#2C1B10] border-[#F97316]'
              : 'bg-white dark:bg-[#13201A] border-[#E3E9E4] dark:border-[#24372E] hover:border-[#F97316]/50'
          }`}
        >
          <p className="text-xs font-semibold text-[#C2410C] dark:text-[#FDBA74]">
            {bn ? 'ঝুঁকিপূর্ণ ও নিষ্ক্রিয়' : 'At Risk / Inactive'}
          </p>
          <p className="text-2xl sm:text-3xl font-extrabold text-[#EA580C] dark:text-[#FDBA74] tabular-nums mt-1 leading-none">
            {messKpis.atRisk}
          </p>
          <p className="text-[11px] text-[#6B7F74] dark:text-[#869B8F] mt-2">
            {bn ? 'ফলো-আপ প্রয়োজন' : 'Needs follow-up'}
          </p>
        </button>

        <div className="rounded-2xl bg-white dark:bg-[#13201A] border border-[#E3E9E4] dark:border-[#24372E] shadow-soft p-4">
          <p className="text-xs font-semibold text-[#55695E] dark:text-[#9BB0A3]">
            {bn ? 'মোট সদস্য ও খালি সিট' : 'Members & Vacant'}
          </p>
          <div className="flex items-baseline gap-2 mt-1">
            <span className="text-2xl sm:text-3xl font-extrabold text-[#0B5D3B] dark:text-[#6EE7B7] tabular-nums leading-none">
              {messKpis.totalMembers}
            </span>
            <span className="text-xs font-bold text-[#F97316] tabular-nums">
              / {messKpis.totalVacant} {bn ? 'খালি' : 'vacant'}
            </span>
          </div>
          <p className="text-[11px] text-[#6B7F74] dark:text-[#869B8F] mt-2">
            {bn ? 'অ্যাপ + অফলাইন মোট' : 'App + offline combined'}
          </p>
        </div>
      </div>

      {/* Duplicate-name warning banner */}
      {!loading && duplicateGroupCount > 0 && (
        <div className="rounded-2xl bg-[#FFF7ED] dark:bg-[#2C1B10] border border-[#F97316]/35 px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
          <div className="flex items-start gap-2.5 text-xs sm:text-sm text-[#9A3412] dark:text-[#FDBA74]">
            <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-[#F97316]" />
            <span>
              {bn
                ? `${duplicateGroupCount}টি একই নামের মেস গ্রুপ পাওয়া গেছে। শর্ট আইডি ও তৈরির তারিখ দেখে আলাদা করুন।`
                : `${duplicateGroupCount} duplicate mess name ${duplicateGroupCount === 1 ? 'group' : 'groups'} detected. Use short ID & created date to tell them apart.`}
            </span>
          </div>
          <button
            type="button"
            onClick={() => setDuplicatesOnly((prev) => !prev)}
            className={`min-h-[36px] px-3.5 rounded-xl text-xs font-bold whitespace-nowrap shrink-0 cursor-pointer border transition-colors ${
              duplicatesOnly
                ? 'bg-[#F97316] border-[#F97316] text-white'
                : 'bg-white dark:bg-[#13201A] border-[#F97316]/40 text-[#C2410C] dark:text-[#FDBA74] hover:bg-[#FFEDD5]'
            }`}
          >
            {duplicatesOnly
              ? bn
                ? 'সব দেখান'
                : 'Show all'
              : bn
                ? 'শুধু ডুপ্লিকেট'
                : 'Show duplicates'}
          </button>
        </div>
      )}

      {/* Sticky Mobile Filter Chips — aligned cleanly under h-16 header */}
      <div className="sticky top-[calc(var(--env-bar-height)+4rem)] lg:static z-10 -mx-3 px-3 sm:-mx-6 sm:px-6 lg:mx-0 lg:px-0 py-2 lg:py-0 bg-[#F7F8F5]/95 dark:bg-[#0D1612]/95 lg:bg-transparent backdrop-blur-sm lg:backdrop-blur-none border-b border-[#E3E9E4] dark:border-[#24372E] lg:border-none">
        <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-0.5">
          {lifecycleOptions.map((st) => {
            const active = statusFilter === st;
            const label =
              st === 'all'
                ? bn
                  ? 'সব স্ট্যাটাস'
                  : 'All'
                : getMessStatusLabel(st, lang);
            return (
              <button
                key={st}
                type="button"
                onClick={() => setStatusFilter(st)}
                className={`min-h-[38px] px-3.5 rounded-xl border text-xs font-bold whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                  active
                    ? 'bg-[#0B5D3B] border-[#0B5D3B] text-white shadow-xs'
                    : 'bg-white dark:bg-[#13201A] border-[#E3E9E4] dark:border-[#24372E] text-[#415349] dark:text-[#B9CABC] hover:bg-[#EAF4EE] dark:hover:bg-[#1B2C24]'
                }`}
              >
                {label}
              </button>
            );
          })}
          <button
            type="button"
            onClick={() => setVerifiedOnly((v) => !v)}
            className={`min-h-[38px] px-3.5 rounded-xl border text-xs font-bold whitespace-nowrap shrink-0 inline-flex items-center gap-1.5 transition-colors cursor-pointer ${
              verifiedOnly
                ? 'bg-[#063D27] border-[#063D27] text-white shadow-xs'
                : 'bg-white dark:bg-[#13201A] border-[#E3E9E4] dark:border-[#24372E] text-[#0B5D3B] dark:text-[#6EE7B7] hover:bg-[#EAF4EE] dark:hover:bg-[#1B2C24]'
            }`}
          >
            <BadgeCheck className="w-3.5 h-3.5 shrink-0" />
            <span>{bn ? 'যাচাইকৃত' : 'Verified'}</span>
          </button>
        </div>
      </div>

      {/* Search + Area, Health & Sort Controls */}
      <div className="rounded-2xl bg-white dark:bg-[#13201A] border border-[#E3E9E4] dark:border-[#24372E] shadow-soft p-3.5 sm:p-4 flex flex-col lg:flex-row gap-3">
        <div className="relative flex-1 min-w-0">
          <Search className="w-4 h-4 text-[#5B6B62] dark:text-[#98ABA0] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder={
              bn
                ? 'মেসের নাম, এলাকা বা ম্যানেজার খুঁজুন...'
                : 'Search mess name, area, or manager...'
            }
            className="w-full min-h-[44px] pl-10 pr-3.5 rounded-xl bg-[#F7F8F5] dark:bg-[#0D1612] border border-[#E3E9E4] dark:border-[#24372E] text-sm text-[#14201A] dark:text-[#ECF3EE] placeholder:text-[#5B6B62] dark:placeholder:text-[#98ABA0] focus:outline-none focus:bg-white dark:focus:bg-[#13201A] focus:border-[#0B5D3B]"
          />
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-3 lg:flex lg:flex-nowrap gap-2 shrink-0">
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
            aria-label={bn ? 'হেলথ স্কোর ফিল্টার' : 'Filter by health score'}
            value={healthFilter}
            onChange={(e) =>
              setHealthFilter(
                e.target.value as 'all' | 'healthy' | 'watch' | 'risk'
              )
            }
            className="min-h-[44px] px-3 rounded-xl bg-[#F7F8F5] dark:bg-[#0D1612] border border-[#E3E9E4] dark:border-[#24372E] text-sm font-semibold text-[#14201A] dark:text-[#ECF3EE] focus:outline-none focus:border-[#0B5D3B]"
          >
            <option value="all">{bn ? 'সব হেলথ' : 'All health'}</option>
            <option value="healthy">{bn ? 'সুস্থ (৭৫+)' : 'Healthy (75+)'}</option>
            <option value="watch">{bn ? 'নজরদারি (৪৫–৭৪)' : 'Watch (45–74)'}</option>
            <option value="risk">{bn ? 'ঝুঁকি (<৪৫)' : 'At Risk (<45)'}</option>
          </select>

          <select
            aria-label={bn ? 'সাজানোর ধরন' : 'Sort messes'}
            value={sortBy}
            onChange={(e) =>
              setSortBy(
                e.target.value as 'created' | 'members' | 'activity' | 'health'
              )
            }
            className="col-span-2 sm:col-span-1 min-h-[44px] px-3 rounded-xl bg-[#F7F8F5] dark:bg-[#0D1612] border border-[#E3E9E4] dark:border-[#24372E] text-sm font-semibold text-[#14201A] dark:text-[#ECF3EE] focus:outline-none focus:border-[#0B5D3B]"
          >
            <option value="created">{bn ? 'নতুন তৈরি' : 'Newest'}</option>
            <option value="members">{bn ? 'সদস্য সংখ্যা' : 'Members'}</option>
            <option value="activity">
              {bn ? 'শেষ কার্যক্রম' : 'Last Activity'}
            </option>
            <option value="health">{bn ? 'হেলথ স্কোর' : 'Health Score'}</option>
          </select>
        </div>
      </div>

      {/* Loading Skeleton / Error / Empty */}
      {loading ? (
        <div className="space-y-3">
          {Array.from({ length: 5 }).map((_, i) => (
            <div
              key={i}
              className="p-4 rounded-2xl bg-white dark:bg-[#13201A] border border-[#E3E9E4] dark:border-[#24372E] flex items-center justify-between gap-3 animate-pulse"
            >
              <div className="flex items-center gap-3 min-w-0 flex-1">
                <div className="w-10 h-10 rounded-xl bg-[#EAF4EE] dark:bg-[#1C3A2C] shrink-0" />
                <div className="space-y-2 flex-1">
                  <div className="h-3.5 w-40 rounded bg-[#E3E9E4] dark:bg-[#24372E]" />
                  <div className="h-3 w-32 rounded bg-[#F1F5F2] dark:bg-[#1C2D24]" />
                </div>
              </div>
              <div className="h-6 w-14 rounded-lg bg-[#E3E9E4] dark:bg-[#24372E] shrink-0" />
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
          <Building2 className="w-9 h-9 text-[#5B6B62] dark:text-[#98ABA0] mx-auto" />
          <p className="text-sm font-semibold text-[#14201A] dark:text-[#ECF3EE]">
            {bn ? 'কোনো মেস পাওয়া যায়নি।' : 'No messes found.'}
          </p>
          {(statusFilter !== 'all' ||
            areaFilter !== 'all' ||
            verifiedOnly ||
            healthFilter !== 'all' ||
            duplicatesOnly ||
            search.trim()) && (
            <button
              type="button"
              onClick={() => {
                setSearch('');
                setAreaFilter('all');
                setStatusFilter('all');
                setVerifiedOnly(false);
                setHealthFilter('all');
                setDuplicatesOnly(false);
              }}
              className="min-h-[40px] px-4 rounded-xl border border-[#E3E9E4] dark:border-[#24372E] text-xs font-bold text-[#0B5D3B] dark:text-[#6EE7B7] hover:bg-[#EAF4EE] dark:hover:bg-[#1B2C24] whitespace-nowrap cursor-pointer"
            >
              {bn ? 'সব ফিল্টার রিসেট করুন' : 'Reset filters'}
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
                    <th className="py-3.5 px-4">{bn ? 'মেস ও এলাকা' : 'Mess & Area'}</th>
                    <th className="py-3.5 px-4">{bn ? 'ম্যানেজার (মাস্ক)' : 'Manager'}</th>
                    <th className="py-3.5 px-4">{bn ? 'সদস্য / খালি' : 'Members / Vacant'}</th>
                    <th className="py-3.5 px-4">{bn ? 'তৈরি / শেষ কাজ' : 'Created / Active'}</th>
                    <th className="py-3.5 px-4">{bn ? 'হেলথ ও স্ট্যাটাস' : 'Health & Status'}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E3E9E4] dark:divide-[#24372E] text-sm">
                  {pageItems.map((m) => {
                    const bucket = m.activityStatus ?? classifyMessStatus(m);
                    const flags = m.healthFlags ?? [];
                    const health = computeMessHealthScore(m);
                    const isDuplicate =
                      (duplicateNameCounts.get(m.name.trim().toLowerCase()) ?? 0) > 1;
                    return (
                      <tr
                        key={m.id}
                        onClick={() => void openMessDetail(m)}
                        className="hover:bg-[#F7F8F5] dark:hover:bg-[#1B2C24] cursor-pointer transition-colors"
                      >
                        <td className="py-3.5 px-4">
                          <div className="flex items-center gap-3">
                            <span className="w-10 h-10 rounded-xl bg-[#EAF4EE] dark:bg-[#1B2C24] text-[#0B5D3B] dark:text-[#6EE7B7] flex items-center justify-center shrink-0 font-bold text-sm">
                              <Building2 className="w-4 h-4" />
                            </span>
                            <div className="min-w-0">
                              <div className="font-bold text-[15px] text-[#14201A] dark:text-[#ECF3EE] flex items-center gap-1.5 flex-wrap leading-snug">
                                <span className="truncate max-w-[240px]">{m.name}</span>
                                {m.verified && (
                                  <BadgeCheck
                                    className="w-4 h-4 text-[#0B5D3B] dark:text-[#6EE7B7] shrink-0"
                                    aria-label={bn ? 'যাচাইকৃত' : 'Verified'}
                                  />
                                )}
                                {isDuplicate && (
                                  <span className="rounded px-1.5 py-0.5 text-[10px] font-bold bg-[#FFF7ED] dark:bg-[#2C1B10] text-[#C2410C] dark:text-[#FDBA74]">
                                    {bn ? 'একই নাম' : 'Dup'}
                                  </span>
                                )}
                              </div>
                              <div className="text-xs text-[#55695E] dark:text-[#9BB0A3] mt-0.5 tabular-nums flex items-center gap-1.5">
                                <span>{normalizeCanonicalArea(m.area, lang, bn ? 'এলাকা নেই' : 'No area')}</span>
                                <span className="text-[#CBD5CE] dark:text-[#334A3F]">·</span>
                                <span className="text-[#6B7F74] dark:text-[#869B8F]">#{formatMessShortId(m.id)}</span>
                              </div>
                            </div>
                          </div>
                        </td>
                        <td className="py-3.5 px-4">
                          <div className="font-semibold text-sm text-[#14201A] dark:text-[#ECF3EE]">
                            {m.managerName}
                          </div>
                          <div className="text-xs text-[#6B7F74] dark:text-[#869B8F] tabular-nums mt-0.5">
                            {maskEmailForDisplay(m.managerEmail)}
                          </div>
                        </td>
                        <td className="py-3.5 px-4 tabular-nums">
                          <div className="font-bold text-sm text-[#0B5D3B] dark:text-[#6EE7B7]">
                            {m.memberCount}{' '}
                            <span className="text-xs font-medium text-[#55695E] dark:text-[#9BB0A3]">
                              {bn ? 'জন সদস্য' : m.memberCount === 1 ? 'member' : 'members'}
                            </span>
                          </div>
                          <div className="text-xs text-[#F97316] font-semibold mt-0.5">
                            {bn
                              ? `খালি সিট: ${m.vacantSeats ?? 0}`
                              : `Vacant: ${m.vacantSeats ?? 0}`}
                          </div>
                        </td>
                        <td className="py-3.5 px-4 text-xs text-[#55695E] dark:text-[#9BB0A3] tabular-nums space-y-0.5">
                          <div>{formatMsDate(m.createdAtMs, lang)}</div>
                          <div className="text-[#6B7F74] dark:text-[#869B8F]">{formatMsDate(m.lastActivityAtMs, lang)}</div>
                        </td>
                        <td className="py-3.5 px-4 space-y-1.5">
                          <div className="flex items-center gap-2 flex-wrap">
                            <span
                              className={`inline-flex items-center rounded-lg px-2.5 py-0.5 text-xs font-bold ${getMessStatusBadgeClass(bucket)}`}
                            >
                              {getMessStatusLabel(bucket, lang)}
                            </span>
                            <span
                              className={`inline-flex items-center rounded-lg px-2 py-0.5 text-[11px] font-bold tabular-nums ${health.className}`}
                            >
                              {health.score}/100
                            </span>
                          </div>
                          <div className="w-28 h-1.5 rounded-full bg-[#EFF3F0] dark:bg-[#203028] overflow-hidden">
                            <div
                              className={`h-full rounded-full transition-all ${
                                health.score >= 75
                                  ? 'bg-[#0B5D3B]'
                                  : health.score >= 45
                                    ? 'bg-[#F59E0B]'
                                    : 'bg-[#DC2626]'
                              }`}
                              style={{ width: `${Math.max(4, Math.min(100, health.score))}%` }}
                            />
                          </div>
                          {flags.length > 0 && (
                            <div className="flex flex-wrap gap-1">
                              {flags.map((f) => (
                                <span
                                  key={f.id}
                                  className={`inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[10px] font-bold ${
                                    f.severity === 'danger'
                                      ? 'bg-[#FEF2F2] dark:bg-[#3A1616] text-[#DC2626] dark:text-[#FCA5A5]'
                                      : 'bg-[#FEF3C7] dark:bg-[#33270E] text-[#92400E] dark:text-[#FCD34D]'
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
          </div>

          {/* Mobile Compact Cards: Name + status & health badges + 2-column metadata grid */}
          <div className="lg:hidden space-y-2.5">
            {pageItems.map((m) => {
              const bucket = m.activityStatus ?? classifyMessStatus(m);
              const flags = m.healthFlags ?? [];
              const health = computeMessHealthScore(m);
              const isDuplicate =
                (duplicateNameCounts.get(m.name.trim().toLowerCase()) ?? 0) > 1;
              return (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => void openMessDetail(m)}
                  className="w-full rounded-2xl bg-white dark:bg-[#13201A] border border-[#E3E9E4] dark:border-[#24372E] shadow-soft p-4 text-left space-y-3 cursor-pointer"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="text-sm font-bold text-[#14201A] dark:text-[#ECF3EE] flex items-center gap-1 flex-wrap">
                        <span className="truncate">{m.name}</span>
                        {m.verified && (
                          <BadgeCheck className="w-3.5 h-3.5 text-[#0B5D3B] dark:text-[#6EE7B7] shrink-0" />
                        )}
                        <span className="text-[10px] font-semibold text-[#5B6B62] dark:text-[#98ABA0] tabular-nums">
                          {formatMessShortId(m.id)}
                        </span>
                        {isDuplicate && (
                          <span className="rounded px-1.5 py-0.5 text-[10px] font-bold bg-[#FFF7ED] dark:bg-[#2C1B10] text-[#C2410C] dark:text-[#FDBA74]">
                            {bn ? 'একই নাম' : 'Dup'}
                          </span>
                        )}
                      </div>
                      <div className="text-xs text-[#5B6B62] dark:text-[#98ABA0] truncate">
                        {normalizeCanonicalArea(m.area, lang, bn ? 'এলাকা নেই' : 'No area')}
                      </div>
                    </div>
                    <div className="flex flex-col items-end gap-1 shrink-0">
                      <span
                        className={`inline-flex items-center rounded-md px-2 py-0.5 text-[11px] font-bold ${getMessStatusBadgeClass(bucket)}`}
                      >
                        {getMessStatusLabel(bucket, lang)}
                      </span>
                      <span
                        className={`inline-flex items-center rounded-md px-1.5 py-0.5 text-[10px] font-bold tabular-nums ${health.className}`}
                      >
                        {bn ? 'হেলথ' : 'Health'} {health.score}
                      </span>
                    </div>
                  </div>

                  <div className="grid grid-cols-2 gap-x-3 gap-y-2 rounded-xl bg-[#F7F8F5] dark:bg-[#0D1612] border border-[#E3E9E4] dark:border-[#24372E] p-2.5 text-xs tabular-nums">
                    <div className="min-w-0">
                      <div className="text-[11px] text-[#5B6B62] dark:text-[#98ABA0]">
                        {bn ? 'ম্যানেজার' : 'Manager'}
                      </div>
                      <div className="font-semibold text-[#14201A] dark:text-[#ECF3EE] truncate">
                        {m.managerName}
                      </div>
                    </div>
                    <div className="min-w-0">
                      <div className="text-[11px] text-[#5B6B62] dark:text-[#98ABA0]">
                        {bn ? 'সদস্য / খালি' : 'Members / Vacant'}
                      </div>
                      <div className="font-bold text-[#0B5D3B] dark:text-[#6EE7B7]">
                        {m.memberCount} ·{' '}
                        <span className="text-[#F97316]">
                          {bn
                            ? `খালি ${m.vacantSeats ?? 0}`
                            : `${m.vacantSeats ?? 0} vac`}
                        </span>
                      </div>
                    </div>
                    <div className="min-w-0">
                      <div className="text-[11px] text-[#5B6B62] dark:text-[#98ABA0]">
                        {bn ? 'তৈরি' : 'Created'}
                      </div>
                      <div className="font-medium text-[#14201A] dark:text-[#ECF3EE]">
                        {formatMsDate(m.createdAtMs, lang)}
                      </div>
                    </div>
                    <div className="min-w-0">
                      <div className="text-[11px] text-[#5B6B62] dark:text-[#98ABA0]">
                        {bn ? 'শেষ সক্রিয়' : 'Last Active'}
                      </div>
                      <div className="font-medium text-[#14201A] dark:text-[#ECF3EE]">
                        {formatMsDate(m.lastActivityAtMs, lang)}
                      </div>
                    </div>
                  </div>

                  {flags.length > 0 && (
                    <div className="flex flex-wrap gap-1">
                      {flags.slice(0, 2).map((f) => (
                        <span
                          key={f.id}
                          className={`inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[10px] font-bold ${
                            f.severity === 'danger'
                              ? 'bg-[#FEF2F2] dark:bg-[#3A1616] text-[#DC2626] dark:text-[#FCA5A5]'
                              : 'bg-[#FEF3C7] dark:bg-[#33270E] text-[#92400E] dark:text-[#FCD34D]'
                          }`}
                        >
                          <AlertTriangle className="w-2.5 h-2.5" />
                          {bn ? f.bn : f.en}
                        </span>
                      ))}
                    </div>
                  )}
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

      {/* Mess 360 Drawer */}
      {selectedMess && (
        <AdminMess360Drawer
          mess={selectedMess}
          usersById={usersById}
          actorEmail={actorEmail}
          canAct={canAct}
          onClose={() => {
            setSelectedMess(null);
            setDetail(null);
          }}
          onBroadcastMess={(mess) => {
            setSelectedMess(null);
            if (onBroadcastMess) {
              onBroadcastMess(mess);
            } else {
              navigate('/admin/broadcasts');
            }
          }}
          onOpenViewAs={(messId, role) => {
            const params = new URLSearchParams({
              name: selectedMess.name,
              from: 'messes',
            });
            navigate(`/admin/view-as/${messId}/${role}?${params.toString()}`);
          }}
          onRequestToggleStatus={(d) => {
            setDetail(d);
            setStatusReason('');
            setStatusError(null);
            setStatusModalOpen(true);
          }}
          onRequestTransferManager={(d) => {
            setDetail(d);
            const firstEligible = d.members.find(
              (m) =>
                m.status === 'active' &&
                !m.isOffline &&
                m.uid != null &&
                m.role !== 'manager'
            );
            setNewManagerId(firstEligible?.id ?? '');
            setTransferReason('');
            setTransferError(null);
            setTransferOpen(true);
          }}
          onUpdated={loadMesses}
        />
      )}

      {/* Confirm Deactivate (Type-to-confirm) / Reactivate Modal */}
      {statusModalOpen && detail && !detail.mess.deactivated && (
        <DangerConfirmModal
          open
          title={bn ? 'মেসটি নিষ্ক্রিয় করবেন?' : 'Deactivate this mess?'}
          description={
            bn
              ? `“${detail.mess.name}” নিষ্ক্রিয় করলে কোনো ডেটা মুছে যাবে না, শুধু নতুন এন্ট্রি বন্ধ থাকবে। অডিট লগে সংরক্ষিত হবে।`
              : `“${detail.mess.name}” will pause new edits with all records preserved. Logged in audit log.`
          }
          confirmWord={detail.mess.name}
          requireReason
          busy={statusSaving}
          error={statusError}
          confirmLabel={bn ? 'নিষ্ক্রিয় করুন' : 'Deactivate Mess'}
          onCancel={() => setStatusModalOpen(false)}
          onConfirm={(r) => executeStatusToggle(r)}
        />
      )}

      {statusModalOpen && detail && detail.mess.deactivated && (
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
              {bn ? 'মেসটি পুনরায় সক্রিয় করবেন?' : 'Reactivate this mess?'}
            </h3>
            <p className="text-sm text-[#5B6B62] dark:text-[#98ABA0]">
              {bn
                ? `“${detail.mess.name}” আবার স্বাভাবিকভাবে ব্যবহার করা যাবে।`
                : `“${detail.mess.name}” will become active again.`}
            </p>
            {statusError && (
              <div className="rounded-xl bg-[#FEF2F2] dark:bg-[#3A1616] border border-[#DC2626]/25 p-3 text-xs font-semibold text-[#DC2626] dark:text-[#FCA5A5]">
                {statusError}
              </div>
            )}
            <input
              type="text"
              maxLength={300}
              value={statusReason}
              onChange={(e) => setStatusReason(e.target.value)}
              placeholder={bn ? 'কারণ (ঐচ্ছিক)...' : 'Reason (optional)...'}
              className="w-full min-h-[44px] px-3.5 rounded-xl bg-white dark:bg-[#0D1612] border border-[#E3E9E4] dark:border-[#24372E] text-sm text-[#14201A] dark:text-[#ECF3EE]"
            />
            <div className="flex gap-2.5 pt-1">
              <button
                type="submit"
                disabled={statusSaving}
                className="flex-1 min-h-[44px] px-4 rounded-xl bg-[#0B5D3B] hover:bg-[#063D27] text-white text-sm font-bold inline-flex items-center justify-center gap-2 whitespace-nowrap cursor-pointer disabled:opacity-60"
              >
                {statusSaving && <Loader2 className="w-4 h-4 animate-spin" />}
                <span>{bn ? 'নিশ্চিত করুন' : 'Confirm'}</span>
              </button>
              <button
                type="button"
                disabled={statusSaving}
                onClick={() => setStatusModalOpen(false)}
                className="flex-1 min-h-[44px] px-4 rounded-xl border border-[#E3E9E4] dark:border-[#24372E] text-sm font-semibold text-[#14201A] dark:text-[#ECF3EE] whitespace-nowrap cursor-pointer"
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
              <div className="rounded-xl bg-[#FEF2F2] dark:bg-[#3A1616] border border-[#DC2626]/25 p-3 text-xs font-semibold text-[#DC2626] dark:text-[#FCA5A5]">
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
                className="w-full min-h-[44px] px-3.5 rounded-xl bg-white dark:bg-[#0D1612] border border-[#E3E9E4] dark:border-[#24372E] text-sm text-[#14201A] dark:text-[#ECF3EE] focus:outline-none focus:border-[#0B5D3B]"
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
                className="w-full min-h-[44px] px-3.5 rounded-xl bg-white dark:bg-[#0D1612] border border-[#E3E9E4] dark:border-[#24372E] text-sm text-[#14201A] dark:text-[#ECF3EE] focus:outline-none focus:border-[#0B5D3B]"
              />
            </div>

            <div className="flex gap-2.5 pt-1">
              <button
                type="submit"
                disabled={transferSaving}
                className="flex-1 min-h-[44px] px-4 rounded-xl bg-[#0B5D3B] hover:bg-[#063D27] text-white text-sm font-bold inline-flex items-center justify-center gap-2 whitespace-nowrap cursor-pointer disabled:opacity-60"
              >
                {transferSaving && <Loader2 className="w-4 h-4 animate-spin" />}
                <span>{bn ? 'ম্যানেজার বদল করুন' : 'Confirm Transfer'}</span>
              </button>
              <button
                type="button"
                disabled={transferSaving}
                onClick={() => setTransferOpen(false)}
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
