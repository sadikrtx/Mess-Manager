import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  BadgeCheck,
  Building2,
  CheckCircle2,
  Loader2,
  RefreshCw,
  Search,
  ShieldCheck,
  ShieldOff,
  X,
  XCircle,
} from 'lucide-react';
import { usePreferences } from '../../contexts/PreferencesContext';
import { useToast } from '../../contexts/ToastContext';
import {
  maskEmailForDisplay,
  type PlatformAdminRole,
} from '../../lib/adminConfig';
import { canPerformManagerAdminAction } from '../../lib/adminEngine';
import {
  fetchMessReportsForAdminStudio,
  type AdminMessSummaryOption,
} from '../../lib/adminFeedStudioService';
import {
  adminToggleMessVerified,
  fetchAllAdminUsersAndMesses,
  type AdminMessSummary,
} from '../../lib/adminService';
import { formatMessShortId, normalizeCanonicalArea } from '../../lib/areaDiscoveryEngine';
import { getSafeUiErrorMessage } from '../../lib/authErrors';

interface AdminVerificationTabProps {
  actorEmail: string;
  adminRole: PlatformAdminRole;
  onOpenMess: (messId: string) => void;
}

type VerifBucket = 'eligible' | 'verified' | 'ineligible';

interface EvaluatedMessRow {
  mess: AdminMessSummary;
  canonicalArea: string;
  ageDays: number | null;
  hasMinMembers: boolean;
  hasMinAge: boolean;
  isActive: boolean;
  hasHisabClarity: boolean;
  hisabClarityPct: number | null;
  closedMonthsCount: number;
  eligible: boolean;
  blockingReasonsBn: string[];
  blockingReasonsEn: string[];
  isDuplicateName: boolean;
}

const DAY_MS = 24 * 60 * 60 * 1000;

export const AdminVerificationTab: React.FC<AdminVerificationTabProps> = ({
  actorEmail,
  adminRole,
  onOpenMess,
}) => {
  const { lang } = usePreferences();
  const bn = lang !== 'en';
  const { showToast } = useToast();
  const canAct = canPerformManagerAdminAction(adminRole);

  const [messes, setMesses] = useState<AdminMessSummary[]>([]);
  const [reportMap, setReportMap] = useState<Map<string, AdminMessSummaryOption>>(
    new Map()
  );
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [bucket, setBucket] = useState<VerifBucket>('eligible');
  const [search, setSearch] = useState('');

  // Approve / Reject modal
  const [modalRow, setModalRow] = useState<EvaluatedMessRow | null>(null);
  const [modalTarget, setModalTarget] = useState<boolean>(true);
  const [reason, setReason] = useState('');
  const [saving, setSaving] = useState(false);
  const [modalErr, setModalErr] = useState<string | null>(null);

  const loadData = async () => {
    setLoading(true);
    setError(null);
    try {
      const [res, reports] = await Promise.all([
        fetchAllAdminUsersAndMesses(),
        fetchMessReportsForAdminStudio().catch(() => [] as AdminMessSummaryOption[]),
      ]);
      setMesses(res.messes);
      const rMap = new Map<string, AdminMessSummaryOption>();
      for (const r of reports) rMap.set(r.messId, r);
      setReportMap(rMap);
    } catch (err) {
      console.error('Failed to load verification queue:', err);
      setError(
        bn
          ? 'ভেরিফিকেশন কিউ লোড করা যায়নি। আবার চেষ্টা করুন।'
          : 'Failed to load verification queue.'
      );
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadData();
  }, []);

  const evaluated = useMemo<EvaluatedMessRow[]>(() => {
    const now = Date.now();
    const nameCounts = new Map<string, number>();
    for (const m of messes) {
      const k = m.name.trim().toLowerCase();
      nameCounts.set(k, (nameCounts.get(k) ?? 0) + 1);
    }

    return messes.map((m) => {
      const rep = reportMap.get(m.id);
      const isActive = !m.closed && !m.deactivated;
      const ageDays =
        m.createdAtMs && m.createdAtMs > 0
          ? Math.max(0, Math.floor((now - m.createdAtMs) / DAY_MS))
          : null;
      const hasMinMembers = m.memberCount >= 3;
      const hasMinAge = ageDays !== null && ageDays >= 7;
      const hisabClarityPct = rep?.hisabClarityPct ?? null;
      const closedMonthsCount = rep?.closedMonthsCount ?? 0;
      const hasHisabClarity =
        (hisabClarityPct !== null && hisabClarityPct >= 60) || closedMonthsCount >= 1;

      const blockingReasonsBn: string[] = [];
      const blockingReasonsEn: string[] = [];
      if (!isActive) {
        blockingReasonsBn.push('মেস বন্ধ বা নিষ্ক্রিয়');
        blockingReasonsEn.push('Mess closed or deactivated');
      }
      if (!hasMinMembers) {
        blockingReasonsBn.push('কমপক্ষে ৩ জন সদস্য প্রয়োজন');
        blockingReasonsEn.push('Requires 3+ members');
      }
      if (!hasMinAge) {
        blockingReasonsBn.push('কমপক্ষে ৭ দিন পুরনো হতে হবে');
        blockingReasonsEn.push('Must be 7+ days old');
      }

      const eligible = isActive && hasMinMembers && hasMinAge;

      return {
        mess: m,
        canonicalArea: normalizeCanonicalArea(m.area, lang, bn ? 'এলাকা নেই' : 'No area'),
        ageDays,
        hasMinMembers,
        hasMinAge,
        isActive,
        hasHisabClarity,
        hisabClarityPct,
        closedMonthsCount,
        eligible,
        blockingReasonsBn,
        blockingReasonsEn,
        isDuplicateName: (nameCounts.get(m.name.trim().toLowerCase()) ?? 0) > 1,
      };
    });
  }, [messes, reportMap, lang, bn]);

  const counts = useMemo(() => {
    let eligible = 0;
    let verified = 0;
    let ineligible = 0;
    for (const r of evaluated) {
      if (r.mess.verified) verified += 1;
      else if (r.eligible) eligible += 1;
      else ineligible += 1;
    }
    return { eligible, verified, ineligible };
  }, [evaluated]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return evaluated
      .filter((r) => {
        if (bucket === 'verified' && !r.mess.verified) return false;
        if (bucket === 'eligible' && (r.mess.verified || !r.eligible)) return false;
        if (bucket === 'ineligible' && (r.mess.verified || r.eligible)) return false;
        if (!q) return true;
        return (
          r.mess.name.toLowerCase().includes(q) ||
          r.mess.id.toLowerCase().includes(q) ||
          r.canonicalArea.toLowerCase().includes(q) ||
          r.mess.managerName.toLowerCase().includes(q)
        );
      })
      .sort((a, b) => b.mess.memberCount - a.mess.memberCount);
  }, [evaluated, bucket, search]);

  const openModal = (row: EvaluatedMessRow, targetVerified: boolean) => {
    setModalRow(row);
    setModalTarget(targetVerified);
    setReason('');
    setModalErr(null);
  };

  const handleConfirm = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!modalRow || !canAct || saving) return;
    if (reason.trim().length < 3) {
      setModalErr(
        bn ? 'কমপক্ষে ৩ অক্ষরে কারণ লিখুন।' : 'Please enter a reason (3+ characters).'
      );
      return;
    }
    setSaving(true);
    setModalErr(null);
    try {
      await adminToggleMessVerified({
        mess: {
          id: modalRow.mess.id,
          name: modalRow.mess.name,
          area: modalRow.canonicalArea,
        },
        verified: modalTarget,
        reason: reason.trim(),
        adminEmail: actorEmail,
        eligibilityCheck: modalTarget
          ? {
              eligible: modalRow.eligible,
              blockingReasonsBn: modalRow.blockingReasonsBn,
            }
          : undefined,
      });
      showToast(
        modalTarget
          ? bn
            ? `${modalRow.mess.name} যাচাইকৃত হয়েছে (ব্যাজ লাইভ)`
            : `${modalRow.mess.name} verified (badge live)`
          : bn
            ? `${modalRow.mess.name} থেকে যাচাইকৃত ব্যাজ বাতিল করা হয়েছে`
            : `Verified badge revoked from ${modalRow.mess.name}`,
        'success'
      );
      setModalRow(null);
      await loadData();
    } catch (err) {
      setModalErr(
        getSafeUiErrorMessage(
          err,
          bn ? 'যাচাইকরণ আপডেট করা যায়নি।' : 'Could not update verification status.'
        )
      );
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-5 font-bangla">
      {/* Editorial Hero Header */}
      <section className="rounded-3xl bg-gradient-to-br from-[#0B5D3B] via-[#0B5D3B] to-[#063D27] text-white p-5 sm:p-6 shadow-md">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
          <div className="min-w-0">
            <h2 className="text-xl sm:text-2xl font-bold tracking-tight leading-snug">
              {bn ? 'ভেরিফিকেশন কিউ' : 'Verification Queue'}
            </h2>
            <p className="text-xs sm:text-sm text-white/80 mt-1 leading-relaxed">
              {bn
                ? 'যোগ্যতা যাচাই করে মেসকে লাইভ ভেরিফায়েড ব্যাজ দিন বা বাতিল করুন — প্রতিটি সিদ্ধান্ত অডিট লগে সংরক্ষিত হয়।'
                : 'Review mess eligibility and grant or revoke live verified badges — every decision is audited.'}
            </p>
          </div>
          <button
            type="button"
            onClick={() => void loadData()}
            disabled={loading}
            className="min-h-[42px] px-4 rounded-xl bg-white/12 hover:bg-white/20 border border-white/15 text-xs sm:text-sm font-semibold text-white inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-60 shrink-0 transition-colors"
          >
            <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
            <span>{bn ? 'রিফ্রেশ' : 'Refresh'}</span>
          </button>
        </div>
      </section>

      {/* Elevated Summary Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 sm:gap-4">
        <button
          type="button"
          onClick={() => setBucket('eligible')}
          className={`rounded-2xl border p-4 sm:p-5 text-left transition-all cursor-pointer shadow-soft flex items-center justify-between gap-3 ${
            bucket === 'eligible'
              ? 'bg-[#0B5D3B] border-[#0B5D3B] text-white shadow-md'
              : 'bg-white dark:bg-[#13201A] border-[#E3E9E4] dark:border-[#24372E] hover:border-[#0B5D3B]/45'
          }`}
        >
          <div>
            <p className={`text-xs font-semibold ${bucket === 'eligible' ? 'text-emerald-100' : 'text-[#55695E] dark:text-[#9BB0A3]'}`}>
              {bn ? 'যোগ্য / অপেক্ষমান' : 'Eligible Queue'}
            </p>
            <p className="text-3xl font-extrabold tabular-nums mt-1 leading-none">{counts.eligible}</p>
            <p className={`text-[11px] mt-2 ${bucket === 'eligible' ? 'text-emerald-100/80' : 'text-[#6B7F74]'}`}>
              {bn ? 'অনুমোদনের জন্য প্রস্তুত' : 'Ready for approval'}
            </p>
          </div>
          <span className={`w-11 h-11 rounded-2xl flex items-center justify-center shrink-0 ${bucket === 'eligible' ? 'bg-white/15 text-white' : 'bg-[#EAF4EE] dark:bg-[#1B2C24] text-[#0B5D3B] dark:text-[#6EE7B7]'}`}>
            <ShieldCheck className="w-5 h-5" />
          </span>
        </button>

        <button
          type="button"
          onClick={() => setBucket('verified')}
          className={`rounded-2xl border p-4 sm:p-5 text-left transition-all cursor-pointer shadow-soft flex items-center justify-between gap-3 ${
            bucket === 'verified'
              ? 'bg-[#063D27] border-[#063D27] text-white shadow-md'
              : 'bg-white dark:bg-[#13201A] border-[#E3E9E4] dark:border-[#24372E] hover:border-[#0B5D3B]/45'
          }`}
        >
          <div>
            <p className={`text-xs font-semibold ${bucket === 'verified' ? 'text-emerald-100' : 'text-[#55695E] dark:text-[#9BB0A3]'}`}>
              {bn ? 'যাচাইকৃত (লাইভ)' : 'Verified Live'}
            </p>
            <p className="text-3xl font-extrabold tabular-nums mt-1 leading-none">{counts.verified}</p>
            <p className={`text-[11px] mt-2 ${bucket === 'verified' ? 'text-emerald-100/80' : 'text-[#6B7F74]'}`}>
              {bn ? 'ব্যাজ দৃশ্যমান আছে' : 'Badge visible publicly'}
            </p>
          </div>
          <span className={`w-11 h-11 rounded-2xl flex items-center justify-center shrink-0 ${bucket === 'verified' ? 'bg-white/15 text-white' : 'bg-[#EAF4EE] dark:bg-[#1B2C24] text-[#0B5D3B] dark:text-[#6EE7B7]'}`}>
            <BadgeCheck className="w-5 h-5" />
          </span>
        </button>

        <button
          type="button"
          onClick={() => setBucket('ineligible')}
          className={`rounded-2xl border p-4 sm:p-5 text-left transition-all cursor-pointer shadow-soft flex items-center justify-between gap-3 ${
            bucket === 'ineligible'
              ? 'bg-[#F97316] border-[#F97316] text-white shadow-md'
              : 'bg-white dark:bg-[#13201A] border-[#E3E9E4] dark:border-[#24372E] hover:border-[#F97316]/50'
          }`}
        >
          <div>
            <p className={`text-xs font-semibold ${bucket === 'ineligible' ? 'text-orange-100' : 'text-[#55695E] dark:text-[#9BB0A3]'}`}>
              {bn ? 'শর্ত অপূর্ণ' : 'Pending Criteria'}
            </p>
            <p className="text-3xl font-extrabold tabular-nums mt-1 leading-none">{counts.ineligible}</p>
            <p className={`text-[11px] mt-2 ${bucket === 'ineligible' ? 'text-orange-100/80' : 'text-[#6B7F74]'}`}>
              {bn ? 'আরও তথ্য বা বয়স বাকি' : 'Missing requirements'}
            </p>
          </div>
          <span className={`w-11 h-11 rounded-2xl flex items-center justify-center shrink-0 ${bucket === 'ineligible' ? 'bg-white/15 text-white' : 'bg-[#FFF7ED] dark:bg-[#2C1B10] text-[#F97316]'}`}>
            <AlertTriangle className="w-5 h-5" />
          </span>
        </button>
      </div>

      {/* Search Bar */}
      <div className="relative max-w-md">
        <Search className="w-4 h-4 text-[#6B7F74] absolute left-3 top-1/2 -translate-y-1/2" />
        <input
          type="search"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder={bn ? 'মেসের নাম, এলাকা বা আইডি খুঁজুন…' : 'Search mess, area, or ID…'}
          className="w-full min-h-[42px] pl-9 pr-3 rounded-xl bg-white dark:bg-[#13201A] border border-[#E3E9E4] dark:border-[#24372E] text-sm outline-none focus:border-[#0B5D3B]"
        />
      </div>

      {loading ? (
        <div className="py-12 flex items-center justify-center gap-2 text-sm text-[#55695E]">
          <Loader2 className="w-5 h-5 animate-spin text-[#0B5D3B]" />
          <span>{bn ? 'লোড হচ্ছে…' : 'Loading queue…'}</span>
        </div>
      ) : error ? (
        <div className="rounded-2xl bg-red-50 dark:bg-red-950/30 border border-red-200 dark:border-red-900 p-5 text-sm text-red-700 dark:text-red-300 flex items-center gap-2">
          <AlertCircle className="w-5 h-5 shrink-0" />
          <span>{error}</span>
        </div>
      ) : filtered.length === 0 ? (
        <div className="rounded-2xl bg-white dark:bg-[#13201A] border border-[#E3E9E4] dark:border-[#24372E] p-10 text-center space-y-2">
          <BadgeCheck className="w-9 h-9 text-[#6B7F74] mx-auto opacity-60" />
          <p className="text-sm font-bold text-[#14201A] dark:text-[#ECF3EE]">
            {bn ? 'এই তালিকায় কোনো মেস নেই।' : 'No messes in this queue.'}
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
          {filtered.map((row) => (
            <div
              key={row.mess.id}
              className="rounded-2xl bg-white dark:bg-[#13201A] border border-[#E3E9E4] dark:border-[#24372E] hover:border-[#0B5D3B]/40 p-5 shadow-soft flex flex-col justify-between gap-4 transition-all"
            >
              <div className="space-y-3">
                <div className="flex items-start justify-between gap-2.5">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <span className="w-10 h-10 rounded-xl bg-[#EAF4EE] dark:bg-[#1B2C24] text-[#0B5D3B] dark:text-[#6EE7B7] flex items-center justify-center shrink-0">
                      <Building2 className="w-4 h-4" />
                    </span>
                    <div className="min-w-0">
                      <button
                        type="button"
                        onClick={() => onOpenMess(row.mess.id)}
                        className="text-left text-[15px] font-bold text-[#14201A] dark:text-[#ECF3EE] hover:text-[#0B5D3B] dark:hover:text-[#6EE7B7] truncate block cursor-pointer"
                      >
                        {row.mess.name}
                      </button>
                      <p className="text-xs text-[#6B7F74] dark:text-[#869B8F] tabular-nums">
                        {row.canonicalArea} · #{formatMessShortId(row.mess.id)}
                      </p>
                    </div>
                  </div>
                  {row.mess.verified ? (
                    <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#EAF4EE] dark:bg-[#1B2C24] text-[#0B5D3B] dark:text-[#6EE7B7] text-[11px] font-bold shrink-0">
                      <BadgeCheck className="w-3.5 h-3.5" />
                      {bn ? 'যাচাইকৃত' : 'Verified'}
                    </span>
                  ) : row.eligible ? (
                    <span className="px-2.5 py-1 rounded-lg bg-[#FFF7ED] dark:bg-[#2C1B10] text-[#C2410C] dark:text-[#FDBA74] text-[11px] font-bold shrink-0">
                      {bn ? 'যোগ্য' : 'Eligible'}
                    </span>
                  ) : (
                    <span className="px-2.5 py-1 rounded-lg bg-[#F1F5F2] dark:bg-[#1B2C24] text-[#5B6B62] dark:text-[#98ABA0] text-[11px] font-bold shrink-0">
                      {bn ? 'অযোগ্য' : 'Pending'}
                    </span>
                  )}
                </div>

                {row.isDuplicateName && (
                  <p className="text-xs font-semibold text-amber-700 dark:text-amber-400 inline-flex items-center gap-1.5 bg-amber-50 dark:bg-amber-950/30 px-2.5 py-1 rounded-lg">
                    <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                    {bn ? 'একই নামের একাধিক মেস আছে' : 'Duplicate mess name'}
                  </p>
                )}

                <p className="text-xs text-[#55695E] dark:text-[#9BB0A3] truncate">
                  {bn ? 'ম্যানেজার:' : 'Manager:'}{' '}
                  <span className="font-semibold text-[#14201A] dark:text-[#ECF3EE]">
                    {row.mess.managerName || maskEmailForDisplay(row.mess.managerEmail)}
                  </span>
                </p>

                {/* Eligibility Checklist */}
                <div className="grid grid-cols-2 gap-2 text-xs pt-1">
                  <div className={`rounded-xl px-2.5 py-1.5 flex items-center gap-1.5 font-medium ${row.isActive ? 'bg-[#EAF4EE]/80 dark:bg-[#1B2C24] text-[#063D27] dark:text-[#A7F3D0]' : 'bg-red-50 dark:bg-red-950/30 text-red-600 dark:text-red-300'}`}>
                    {row.isActive ? <CheckCircle2 className="w-3.5 h-3.5 shrink-0" /> : <XCircle className="w-3.5 h-3.5 shrink-0" />}
                    <span>{bn ? 'সক্রিয় মেস' : 'Active'}</span>
                  </div>
                  <div className={`rounded-xl px-2.5 py-1.5 flex items-center gap-1.5 font-medium tabular-nums ${row.hasMinMembers ? 'bg-[#EAF4EE]/80 dark:bg-[#1B2C24] text-[#063D27] dark:text-[#A7F3D0]' : 'bg-[#F7F8F5] dark:bg-[#182820] text-[#6B7F74]'}`}>
                    {row.hasMinMembers ? <CheckCircle2 className="w-3.5 h-3.5 shrink-0" /> : <XCircle className="w-3.5 h-3.5 shrink-0" />}
                    <span>{row.mess.memberCount} {bn ? 'সদস্য' : 'mem'}</span>
                  </div>
                  <div className={`rounded-xl px-2.5 py-1.5 flex items-center gap-1.5 font-medium tabular-nums ${row.hasMinAge ? 'bg-[#EAF4EE]/80 dark:bg-[#1B2C24] text-[#063D27] dark:text-[#A7F3D0]' : 'bg-[#F7F8F5] dark:bg-[#182820] text-[#6B7F74]'}`}>
                    {row.hasMinAge ? <CheckCircle2 className="w-3.5 h-3.5 shrink-0" /> : <XCircle className="w-3.5 h-3.5 shrink-0" />}
                    <span>{row.ageDays !== null ? `${row.ageDays} ${bn ? 'দিন' : 'days'}` : '—'}</span>
                  </div>
                  <div className={`rounded-xl px-2.5 py-1.5 flex items-center gap-1.5 font-medium tabular-nums ${row.hasHisabClarity ? 'bg-[#EAF4EE]/80 dark:bg-[#1B2C24] text-[#063D27] dark:text-[#A7F3D0]' : 'bg-[#F7F8F5] dark:bg-[#182820] text-[#6B7F74]'}`}>
                    {row.hasHisabClarity ? <CheckCircle2 className="w-3.5 h-3.5 shrink-0" /> : <XCircle className="w-3.5 h-3.5 shrink-0" />}
                    <span>{row.hisabClarityPct !== null ? `${row.hisabClarityPct}% ${bn ? 'স্বচ্ছ' : 'clear'}` : bn ? 'নতুন' : 'New'}</span>
                  </div>
                </div>
              </div>

              <div className="flex items-center gap-2 pt-2 border-t border-[#EFF3F0] dark:border-[#203028]">
                <button
                  type="button"
                  onClick={() => onOpenMess(row.mess.id)}
                  className="flex-1 min-h-[40px] rounded-xl border border-[#E3E9E4] dark:border-[#24372E] hover:bg-[#F7F8F5] dark:hover:bg-[#1B2C24] text-xs font-bold text-[#14201A] dark:text-[#ECF3EE] cursor-pointer"
                >
                  {bn ? 'মেস ৩৬০' : 'Mess 360'}
                </button>
                {canAct && (
                  row.mess.verified ? (
                    <button
                      type="button"
                      onClick={() => openModal(row, false)}
                      className="flex-1 min-h-[40px] rounded-xl bg-red-50 dark:bg-red-950/30 text-red-600 dark:text-red-400 text-xs font-bold inline-flex items-center justify-center gap-1 cursor-pointer"
                    >
                      <ShieldOff className="w-3.5 h-3.5" />
                      <span>{bn ? 'বাতিল' : 'Revoke'}</span>
                    </button>
                  ) : (
                    <button
                      type="button"
                      disabled={!row.eligible}
                      onClick={() => openModal(row, true)}
                      className="flex-1 min-h-[40px] rounded-xl bg-[#0B5D3B] hover:bg-[#063D27] text-white text-xs font-bold inline-flex items-center justify-center gap-1 disabled:opacity-40 cursor-pointer"
                    >
                      <ShieldCheck className="w-3.5 h-3.5" />
                      <span>{bn ? 'অনুমোদন' : 'Approve'}</span>
                    </button>
                  )
                )}
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Reason Modal */}
      {modalRow && (
        <div className="fixed inset-0 z-50 bg-black/50 backdrop-blur-[2px] flex items-center justify-center p-4">
          <div className="w-full max-w-md rounded-3xl bg-white dark:bg-[#13201A] border border-[#E3E9E4] dark:border-[#24372E] shadow-2xl p-5 space-y-4">
            <div className="flex items-start justify-between gap-2">
              <div className="flex items-center gap-2">
                <Building2 className="w-5 h-5 text-[#0B5D3B] dark:text-[#6EE7B7]" />
                <h3 className="text-base font-extrabold text-[#14201A] dark:text-[#ECF3EE]">
                  {modalTarget
                    ? bn
                      ? 'ভেরিফায়েড ব্যাজ অনুমোদন'
                      : 'Approve Verified Badge'
                    : bn
                      ? 'ভেরিফায়েড ব্যাজ বাতিল'
                      : 'Revoke Verified Badge'}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setModalRow(null)}
                className="w-8 h-8 rounded-lg hover:bg-[#F7F8F5] dark:hover:bg-[#1B2C24] flex items-center justify-center cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <p className="text-xs text-[#55695E] dark:text-[#9BB0A3]">
              <strong>{modalRow.mess.name}</strong> ({modalRow.canonicalArea})
            </p>
            <form onSubmit={handleConfirm} className="space-y-3">
              <div>
                <label className="block text-xs font-bold mb-1">
                  {bn ? 'কারণ (অডিট লগে সংরক্ষিত হবে)' : 'Reason (recorded in audit log)'}
                </label>
                <textarea
                  value={reason}
                  onChange={(e) => setReason(e.target.value)}
                  rows={3}
                  placeholder={
                    modalTarget
                      ? bn
                        ? 'যেমন: সকল যোগ্যতা পূরণ ও নিয়মিত হিসাব সক্রিয়।'
                        : 'e.g. Eligibility verified and active monthly records.'
                      : bn
                        ? 'যেমন: তথ্য অসঙ্গতি বা দীর্ঘ নিষ্ক্রিয়তা।'
                        : 'e.g. Prolonged inactivity or listing discrepancy.'
                  }
                  className="w-full rounded-xl border border-[#DCE5DF] dark:border-[#24372E] bg-[#F7F8F5] dark:bg-[#182820] p-3 text-sm outline-none focus:border-[#0B5D3B]"
                />
              </div>
              {modalErr && <p className="text-xs font-semibold text-red-600">{modalErr}</p>}
              <div className="flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setModalRow(null)}
                  className="min-h-[42px] px-4 rounded-xl border border-[#E3E9E4] dark:border-[#24372E] text-xs font-bold cursor-pointer"
                >
                  {bn ? 'বাতিল' : 'Cancel'}
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className={`min-h-[42px] px-5 rounded-xl text-white text-xs font-bold cursor-pointer disabled:opacity-60 ${
                    modalTarget ? 'bg-[#0B5D3B] hover:bg-[#063D27]' : 'bg-red-600 hover:bg-red-700'
                  }`}
                >
                  {saving
                    ? bn
                      ? 'সংরক্ষণ হচ্ছে…'
                      : 'Saving…'
                    : modalTarget
                      ? bn
                        ? 'ব্যাজ নিশ্চিত করুন'
                        : 'Confirm Badge'
                      : bn
                        ? 'বাতিল নিশ্চিত করুন'
                        : 'Confirm Revoke'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
