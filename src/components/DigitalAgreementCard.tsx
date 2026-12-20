import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock,
  Download,
  FilePlus2,
  FileText,
  History,
  Loader2,
  Pencil,
  Share2,
  ShieldAlert,
  X,
} from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { usePreferences } from '../contexts/PreferencesContext';
import { useToast } from '../contexts/ToastContext';
import { useOnlineStatus } from '../hooks/useOnlineStatus';
import { formatDisplayDate, getTodayDhakaYMD } from '../lib/dateUtils';
import type { MessMember, MessRoom, MessWithRole } from '../lib/messService';
import {
  copyTextToClipboard,
  exportPagesToPdfBlob,
  triggerBlobDownload,
} from '../lib/reportExporter';
import {
  buildAgreementShareText,
  buildDefaultMealSystemText,
  buildDefaultRulesText,
  formatAgreementTimestamp,
  getAgreementStatusLabel,
  getFriendlyAgreementError,
  splitAgreementVersions,
  validateAgreementDraftInput,
  type DigitalAgreement,
} from '../lib/agreementEngine';
import {
  confirmAgreementByParty,
  createAgreementVersion,
  subscribeMemberAgreements,
  updateAgreementDraftTerms,
} from '../lib/agreementService';

interface DigitalAgreementCardProps {
  mess: MessWithRole;
  member: MessMember;
  rooms: MessRoom[];
}

export const DigitalAgreementCard: React.FC<DigitalAgreementCardProps> = ({
  mess,
  member,
  rooms,
}) => {
  const { user, profile } = useAuth();
  const { lang, bi } = usePreferences();
  const { showToast } = useToast();
  const isOnline = useOnlineStatus();
  const bn = lang === 'bn';

  const isManager =
    mess.myStatus === 'active' && mess.myRole === 'manager';
  const isTargetMember = Boolean(user && member.uid && member.uid === user.uid);
  const canView = Boolean(user && (isManager || isTargetMember));

  const [agreements, setAgreements] = useState<DigitalAgreement[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [historyOpen, setHistoryOpen] = useState(false);

  // Modal state (draft / edit / new version)
  const [modalMode, setModalMode] = useState<'create' | 'edit' | 'new_version' | null>(null);
  const [monthlyRent, setMonthlyRent] = useState('');
  const [seatLabel, setSeatLabel] = useState('');
  const [advanceAmount, setAdvanceAmount] = useState('');
  const [mealSystem, setMealSystem] = useState('');
  const [rulesText, setRulesText] = useState('');
  const [noticePeriodDays, setNoticePeriodDays] = useState('30');
  const [effectiveFrom, setEffectiveFrom] = useState(getTodayDhakaYMD());
  const [changeNote, setChangeNote] = useState('');
  const [formError, setFormError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [exportingPdf, setExportingPdf] = useState(false);

  const captureRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!canView) {
      setAgreements([]);
      setLoading(false);
      return;
    }
    setLoading(true);
    setLoadError(null);
    const unsub = subscribeMemberAgreements({
      messId: mess.id,
      memberId: member.id,
      enabled: true,
      onData: (rows) => {
        setAgreements(rows);
        setLoading(false);
        setLoadError(null);
      },
      onError: (err) => {
        setLoadError(getFriendlyAgreementError(err, lang));
        setLoading(false);
      },
    });
    return () => unsub();
  }, [canView, mess.id, member.id, lang]);

  const { latest, history } = useMemo(
    () => splitAgreementVersions(agreements),
    [agreements]
  );

  const defaultSeatLabel = useMemo(() => {
    const room = member.roomId ? rooms.find((r) => r.id === member.roomId) : null;
    const parts = [room?.name || '', member.bed || ''].filter(Boolean);
    return parts.join(' — ');
  }, [member.roomId, member.bed, rooms]);

  if (!canView) return null;

  const openModal = (mode: 'create' | 'edit' | 'new_version') => {
    if (!isOnline) {
      showToast(bi('অফলাইনে পরিবর্তন করা যাবে না।', 'Offline — changes disabled.'), 'error');
      return;
    }
    setFormError(null);
    if (mode === 'create') {
      setMonthlyRent('0');
      setSeatLabel(defaultSeatLabel);
      setAdvanceAmount('0');
      setMealSystem(buildDefaultMealSystemText(mess.mealSettings, lang));
      setRulesText(buildDefaultRulesText(lang));
      setNoticePeriodDays('30');
      setEffectiveFrom(member.joinDate || getTodayDhakaYMD());
      setChangeNote('');
    } else if (latest) {
      setMonthlyRent(String(latest.monthlyRent));
      setSeatLabel(latest.seatLabel || defaultSeatLabel);
      setAdvanceAmount(String(latest.advanceAmount));
      setMealSystem(latest.mealSystem);
      setRulesText(latest.rulesText);
      setNoticePeriodDays(String(latest.noticePeriodDays));
      setEffectiveFrom(
        mode === 'new_version' ? getTodayDhakaYMD() : latest.effectiveFrom
      );
      setChangeNote(mode === 'new_version' ? '' : latest.changeNote || '');
    }
    setModalMode(mode);
  };

  const handleSaveModal = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user || !modalMode || submitting) return;
    if (!isOnline) {
      setFormError(bi('ইন্টারনেট সংযোগ নেই।', 'No internet connection.'));
      return;
    }
    const validation = validateAgreementDraftInput(
      {
        monthlyRent,
        seatLabel,
        advanceAmount,
        mealSystem,
        rulesText,
        noticePeriodDays,
        effectiveFrom,
        changeNote,
      },
      lang
    );
    if (validation.ok === false) {
      setFormError(validation.error);
      return;
    }

    setSubmitting(true);
    setFormError(null);
    try {
      if (modalMode === 'edit' && latest) {
        await updateAgreementDraftTerms({
          messId: mess.id,
          agreementId: latest.id,
          draft: validation.value,
        });
        showToast(bi('চুক্তির খসড়া আপডেট হয়েছে ✓', 'Agreement draft updated ✓'));
      } else {
        await createAgreementVersion({
          messId: mess.id,
          messName: mess.name,
          memberId: member.id,
          memberUid: member.uid,
          memberName: member.name,
          managerUid: user.uid,
          managerName: profile?.name || user.displayName || 'ম্যানেজার',
          draft: validation.value,
          previousAgreement: modalMode === 'new_version' ? latest : null,
        });
        showToast(
          modalMode === 'new_version'
            ? bi('নতুন ভার্সন তৈরি হয়েছে — উভয়পক্ষের নিশ্চিতকরণ প্রয়োজন ✓', 'New version created — both must confirm ✓')
            : bi('ডিজিটাল চুক্তির খসড়া তৈরি হয়েছে ✓', 'Agreement draft created ✓')
        );
      }
      setModalMode(null);
    } catch (err) {
      setFormError(getFriendlyAgreementError(err, lang));
    } finally {
      setSubmitting(false);
    }
  };

  const handleConfirm = async (party: 'manager' | 'member') => {
    if (!user || !latest || confirming) return;
    if (!isOnline) {
      showToast(bi('অফলাইনে নিশ্চিত করা যাবে না।', 'Cannot confirm while offline.'), 'error');
      return;
    }
    if (!latest.memberUid) {
      showToast(
        bi(
          'অফলাইন সদস্য আগে অ্যাকাউন্টে যুক্ত না হলে ডিজিটাল নিশ্চিতকরণ সম্পন্ন হবে না।',
          'Offline member must link an account before confirming.'
        ),
        'error'
      );
      return;
    }
    setConfirming(true);
    try {
      const nextStatus = await confirmAgreementByParty({
        agreement: latest,
        party,
        actorUid: user.uid,
      });
      showToast(
        nextStatus === 'confirmed'
          ? bi('উভয়পক্ষ চুক্তিপত্র নিশ্চিত করেছেন ✓', 'Agreement confirmed by both parties ✓')
          : bi('আপনার নিশ্চিতকরণ সংরক্ষিত হয়েছে ✓', 'Your confirmation has been recorded ✓')
      );
    } catch (err) {
      showToast(getFriendlyAgreementError(err, lang), 'error');
    } finally {
      setConfirming(false);
    }
  };

  const handleDownloadPdf = async (agreement: DigitalAgreement) => {
    if (!captureRef.current || exportingPdf) return;
    setExportingPdf(true);
    try {
      const slug = `${mess.name}_${member.name}_v${agreement.version}`
        .replace(/[^\w\u0980-\u09FF-]+/g, '_')
        .slice(0, 80);
      const blob = await exportPagesToPdfBlob([captureRef.current]);
      triggerBlobDownload(blob, `${slug}_agreement.pdf`);
      showToast(bi('চুক্তিপত্র PDF ডাউনলোড হয়েছে ✓', 'Agreement PDF downloaded ✓'));
    } catch {
      showToast(bi('PDF তৈরি করা যায়নি।', 'Could not generate PDF.'), 'error');
    } finally {
      setExportingPdf(false);
    }
  };

  const handleShare = async (agreement: DigitalAgreement) => {
    const text = buildAgreementShareText(agreement, lang);
    try {
      if (typeof navigator !== 'undefined' && navigator.share) {
        await navigator.share({
          title: `${mess.name} — v${agreement.version}`,
          text,
        });
        return;
      }
    } catch {
      // Fallback to clipboard copy
    }
    await copyTextToClipboard(text);
    showToast(bi('চুক্তিপত্রের কপি ক্লিপবোর্ডে নেওয়া হয়েছে ✓', 'Agreement text copied ✓'));
  };

  const statusTone = (status: DigitalAgreement['status']) => {
    switch (status) {
      case 'confirmed':
        return 'bg-[#EAF4EE] text-[#0B5D3B] border-[#BBF7D0] dark:bg-emerald-950/50 dark:text-emerald-300 dark:border-emerald-900';
      case 'awaiting_member':
      case 'awaiting_manager':
        return 'bg-[#FFF7ED] text-[#C2410C] border-[#FED7AA] dark:bg-orange-950/40 dark:text-orange-300 dark:border-orange-900';
      case 'superseded':
        return 'bg-gray-100 text-gray-600 border-gray-200 dark:bg-slate-800 dark:text-slate-300 dark:border-slate-700';
      default:
        return 'bg-[#F7F8F5] text-[#5B6B62] border-[#E3E9E4] dark:bg-slate-800 dark:text-slate-300 dark:border-slate-700';
    }
  };

  return (
    <section
      id="agreement"
      className="rounded-2xl bg-white dark:bg-[#141A16] border border-[#E3E9E4] dark:border-[#243028] shadow-soft p-4 sm:p-5 space-y-4"
    >
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="flex items-center gap-2.5">
          <span className="w-9 h-9 rounded-xl bg-[#EAF4EE] dark:bg-emerald-950/60 text-[#0B5D3B] dark:text-emerald-300 flex items-center justify-center shrink-0">
            <FileText className="w-4 h-4" />
          </span>
          <div>
            <h2 className="text-[15px] font-bold text-[#14201A] dark:text-white">
              {bi('ডিজিটাল চুক্তিপত্র', 'Digital Agreement')}
            </h2>
            <p className="text-xs text-[#5B6B62] dark:text-slate-400">
              {bi(
                'শুধু সদস্য ও ম্যানেজার দেখতে পারেন — হিসাব পরিবর্তন করে না',
                'Private to member & manager — never alters hisab amounts'
              )}
            </p>
          </div>
        </div>

        {isManager && !latest && !loading && (
          <button
            type="button"
            onClick={() => openModal('create')}
            className="min-h-[38px] px-3 rounded-xl bg-[#0B5D3B] hover:bg-[#063D27] text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
          >
            <FilePlus2 className="w-3.5 h-3.5" />
            <span>{bi('চুক্তি তৈরি করুন', 'Create draft')}</span>
          </button>
        )}
      </div>

      {loading ? (
        <div className="flex items-center gap-2 text-xs text-[#5B6B62] dark:text-slate-400 py-3">
          <Loader2 className="w-4 h-4 animate-spin" />
          <span>{bi('চুক্তিপত্র লোড হচ্ছে...', 'Loading agreement...')}</span>
        </div>
      ) : loadError ? (
        <div className="rounded-xl border border-red-200 bg-red-50 dark:bg-red-950/40 dark:border-red-900 p-3 text-xs text-red-700 dark:text-red-300">
          {loadError}
        </div>
      ) : !latest ? (
        <div className="rounded-xl border border-dashed border-[#CBD5CE] dark:border-[#2C3A30] p-4 text-center space-y-1.5">
          <p className="text-sm font-semibold text-[#14201A] dark:text-slate-200">
            {bi('কোনো ডিজিটাল চুক্তিপত্র এখনো নেই', 'No digital agreement yet')}
          </p>
          <p className="text-xs text-[#5B6B62] dark:text-slate-400">
            {isManager
              ? bi(
                  'মেসের সেটিংস থেকে ভাড়া, অগ্রিম, মিল সিস্টেম, নিয়ম ও নোটিশ পিরিয়ড নিয়ে খসড়া তৈরি করুন।',
                  'Draft rent, advance, meal system, rules, and notice period from mess settings.'
                )
              : bi(
                  'ম্যানেজার চুক্তিপত্র তৈরি করলে এখানে দেখে নিশ্চিত করতে পারবেন।',
                  'When the manager creates a draft, you can review and confirm it here.'
                )}
          </p>
        </div>
      ) : (
        <div className="space-y-3">
          {/* Printable / PDF Capture Surface */}
          <div
            ref={captureRef}
            className="rounded-xl border border-[#E3E9E4] dark:border-[#243028] bg-[#F7F8F5]/70 dark:bg-[#101512] p-4 space-y-3"
          >
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#E3E9E4] dark:border-[#243028] pb-2.5">
              <div>
                <p className="text-sm font-extrabold text-[#0B5D3B] dark:text-emerald-300">
                  {mess.name} — {bi('ডিজিটাল চুক্তি', 'Digital Agreement')}{' '}
                  <span className="tabular-nums">v{latest.version}</span>
                </p>
                <p className="text-[11px] text-[#5B6B62] dark:text-slate-400">
                  {latest.memberName} ↔ {latest.managerName} ·{' '}
                  {bi('কার্যকর:', 'Effective:')}{' '}
                  <span className="tabular-nums">
                    {formatDisplayDate(latest.effectiveFrom, lang)}
                  </span>
                </p>
              </div>
              <span
                className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1 text-[11px] font-bold ${statusTone(latest.status)}`}
              >
                {latest.status === 'confirmed' ? (
                  <CheckCircle2 className="w-3.5 h-3.5" />
                ) : (
                  <Clock className="w-3.5 h-3.5" />
                )}
                <span>{getAgreementStatusLabel(latest.status, lang)}</span>
              </span>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 text-xs">
              <div className="rounded-lg bg-white dark:bg-[#141A16] border border-[#E3E9E4] dark:border-[#243028] p-2.5">
                <p className="text-[11px] text-[#5B6B62] dark:text-slate-400">
                  {bi('মাসিক ভাড়া', 'Monthly rent')}
                </p>
                <p className="font-extrabold text-[#14201A] dark:text-white tabular-nums">
                  ৳{latest.monthlyRent.toLocaleString('en-US')}
                </p>
              </div>
              <div className="rounded-lg bg-white dark:bg-[#141A16] border border-[#E3E9E4] dark:border-[#243028] p-2.5">
                <p className="text-[11px] text-[#5B6B62] dark:text-slate-400">
                  {bi('অগ্রিম জামানত', 'Advance')}
                </p>
                <p className="font-extrabold text-[#14201A] dark:text-white tabular-nums">
                  ৳{latest.advanceAmount.toLocaleString('en-US')}
                </p>
              </div>
              <div className="rounded-lg bg-white dark:bg-[#141A16] border border-[#E3E9E4] dark:border-[#243028] p-2.5">
                <p className="text-[11px] text-[#5B6B62] dark:text-slate-400">
                  {bi('সিট / রুম', 'Seat / Room')}
                </p>
                <p className="font-bold text-[#14201A] dark:text-white truncate">
                  {latest.seatLabel || bi('নির্ধারিত নয়', 'Not set')}
                </p>
              </div>
              <div className="rounded-lg bg-white dark:bg-[#141A16] border border-[#E3E9E4] dark:border-[#243028] p-2.5">
                <p className="text-[11px] text-[#5B6B62] dark:text-slate-400">
                  {bi('নোটিশ পিরিয়ড', 'Notice period')}
                </p>
                <p className="font-extrabold text-[#14201A] dark:text-white tabular-nums">
                  {bn ? `${latest.noticePeriodDays} দিন` : `${latest.noticePeriodDays} days`}
                </p>
              </div>
            </div>

            <div className="space-y-2 text-xs">
              <div>
                <p className="font-bold text-[#14201A] dark:text-slate-200">
                  {bi('মিল সিস্টেম', 'Meal system')}
                </p>
                <p className="text-[#4B5A52] dark:text-slate-300 mt-0.5 whitespace-pre-wrap">
                  {latest.mealSystem}
                </p>
              </div>
              <div>
                <p className="font-bold text-[#14201A] dark:text-slate-200">
                  {bi('মেসের নিয়মাবলি', 'Mess rules')}
                </p>
                <p className="text-[#4B5A52] dark:text-slate-300 mt-0.5 whitespace-pre-wrap">
                  {latest.rulesText}
                </p>
              </div>
              {latest.changeNote && (
                <div className="rounded-lg bg-[#FFF7ED] dark:bg-orange-950/30 border border-[#FED7AA] dark:border-orange-900 p-2 text-[11px] text-[#9A3412] dark:text-orange-200">
                  <strong>{bi('পরিবর্তনের কারণ:', 'Change note:')}</strong>{' '}
                  {latest.changeNote}
                </div>
              )}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-2 border-t border-[#E3E9E4] dark:border-[#243028] text-[11px]">
              <div className="flex items-center justify-between gap-2 rounded-lg bg-white dark:bg-[#141A16] px-3 py-2 border border-[#E3E9E4] dark:border-[#243028]">
                <span className="font-semibold text-[#14201A] dark:text-slate-200">
                  {bi('ম্যানেজার:', 'Manager:')}
                </span>
                <span
                  className={
                    latest.managerConfirmed
                      ? 'font-bold text-[#0B5D3B] dark:text-emerald-300 tabular-nums'
                      : 'text-[#C2410C] dark:text-orange-300 font-semibold'
                  }
                >
                  {latest.managerConfirmed
                    ? formatAgreementTimestamp(latest.managerConfirmedAtMs, lang)
                    : bi('অপেক্ষমাণ', 'Pending')}
                </span>
              </div>
              <div className="flex items-center justify-between gap-2 rounded-lg bg-white dark:bg-[#141A16] px-3 py-2 border border-[#E3E9E4] dark:border-[#243028]">
                <span className="font-semibold text-[#14201A] dark:text-slate-200">
                  {bi('সদস্য:', 'Member:')}
                </span>
                <span
                  className={
                    latest.memberConfirmed
                      ? 'font-bold text-[#0B5D3B] dark:text-emerald-300 tabular-nums'
                      : 'text-[#C2410C] dark:text-orange-300 font-semibold'
                  }
                >
                  {latest.memberConfirmed
                    ? formatAgreementTimestamp(latest.memberConfirmedAtMs, lang)
                    : bi('অপেক্ষমাণ', 'Pending')}
                </span>
              </div>
            </div>

            <p className="text-[10px] text-[#5B6B62] dark:text-slate-400 flex items-center gap-1 pt-0.5">
              <ShieldAlert className="w-3 h-3 shrink-0" />
              <span>
                {bi(
                  'এই চুক্তিপত্র কোনো হিসাবের পরিমাণ স্বয়ংক্রিয়ভাবে পরিবর্তন করে না। ফোন নম্বর এখানে প্রদর্শিত হয় না।',
                  'This agreement never changes hisab amounts automatically. Raw phone numbers are never shown.'
                )}
              </span>
            </p>
          </div>

          {/* Action Buttons */}
          <div className="flex flex-wrap items-center gap-2">
            {isManager && latest.status === 'draft' && (
              <button
                type="button"
                onClick={() => openModal('edit')}
                className="min-h-[38px] px-3 rounded-xl border border-[#E3E9E4] dark:border-[#29362E] text-xs font-bold text-[#14201A] dark:text-slate-200 inline-flex items-center gap-1.5 cursor-pointer"
              >
                <Pencil className="w-3.5 h-3.5" />
                <span>{bi('খসড়া সম্পাদনা', 'Edit draft')}</span>
              </button>
            )}

            {isManager && !latest.managerConfirmed && latest.status !== 'superseded' && (
              <button
                type="button"
                disabled={confirming}
                onClick={() => void handleConfirm('manager')}
                className="min-h-[38px] px-3.5 rounded-xl bg-[#0B5D3B] hover:bg-[#063D27] text-white text-xs font-bold inline-flex items-center gap-1.5 disabled:opacity-50 cursor-pointer"
              >
                {confirming ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <CheckCircle2 className="w-3.5 h-3.5" />
                )}
                <span>{bi('ম্যানেজার নিশ্চিত করুন', 'Confirm as manager')}</span>
              </button>
            )}

            {isTargetMember && !latest.memberConfirmed && latest.status !== 'superseded' && (
              <button
                type="button"
                disabled={confirming}
                onClick={() => void handleConfirm('member')}
                className="min-h-[38px] px-3.5 rounded-xl bg-[#F97316] hover:bg-orange-600 text-white text-xs font-bold inline-flex items-center gap-1.5 disabled:opacity-50 cursor-pointer"
              >
                {confirming ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <CheckCircle2 className="w-3.5 h-3.5" />
                )}
                <span>{bi('সম্মত ও নিশ্চিত করুন', 'Agree & confirm')}</span>
              </button>
            )}

            {isManager && latest.status !== 'draft' && (
              <button
                type="button"
                onClick={() => openModal('new_version')}
                className="min-h-[38px] px-3 rounded-xl border border-[#0B5D3B] text-[#0B5D3B] dark:text-emerald-300 dark:border-emerald-700 text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
              >
                <FilePlus2 className="w-3.5 h-3.5" />
                <span>{bi('নতুন ভার্সন তৈরি', 'New version')}</span>
              </button>
            )}

            <button
              type="button"
              disabled={exportingPdf}
              onClick={() => void handleDownloadPdf(latest)}
              className="min-h-[38px] px-3 rounded-xl border border-[#E3E9E4] dark:border-[#29362E] text-xs font-bold text-[#14201A] dark:text-slate-200 inline-flex items-center gap-1.5 disabled:opacity-50 cursor-pointer"
            >
              {exportingPdf ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Download className="w-3.5 h-3.5" />
              )}
              <span>{bi('PDF কপি', 'PDF copy')}</span>
            </button>

            <button
              type="button"
              onClick={() => void handleShare(latest)}
              className="min-h-[38px] px-3 rounded-xl border border-[#E3E9E4] dark:border-[#29362E] text-xs font-bold text-[#14201A] dark:text-slate-200 inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Share2 className="w-3.5 h-3.5" />
              <span>{bi('শেয়ার / কপি', 'Share / copy')}</span>
            </button>
          </div>

          {!latest.memberUid && (
            <p className="text-[11px] text-[#C2410C] dark:text-orange-300">
              {bi(
                'সদস্য এখনো অ্যাপ অ্যাকাউন্টে যুক্ত হননি — যুক্ত হলে তিনি নিশ্চিত করতে পারবেন।',
                'Member has not linked an app account yet — once linked, they can confirm.'
              )}
            </p>
          )}

          {/* Archived Versions History */}
          {history.length > 0 && (
            <div className="pt-1">
              <button
                type="button"
                onClick={() => setHistoryOpen((o) => !o)}
                className="inline-flex items-center gap-1.5 text-xs font-bold text-[#5B6B62] dark:text-slate-300 hover:text-[#0B5D3B] cursor-pointer"
              >
                <History className="w-3.5 h-3.5" />
                <span>
                  {bi(
                    `পুরনো ভার্সন ইতিহাস (${history.length})`,
                    `Previous versions (${history.length})`
                  )}
                </span>
                {historyOpen ? (
                  <ChevronUp className="w-3.5 h-3.5" />
                ) : (
                  <ChevronDown className="w-3.5 h-3.5" />
                )}
              </button>

              {historyOpen && (
                <div className="mt-2 space-y-2">
                  {history.map((old) => (
                    <div
                      key={old.id}
                      className="rounded-xl border border-[#E3E9E4] dark:border-[#243028] bg-[#F7F8F5] dark:bg-[#101512] p-3 text-xs space-y-1"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-bold text-[#14201A] dark:text-white tabular-nums">
                          v{old.version} — ৳{old.monthlyRent.toLocaleString('en-US')}/{bi('মাস', 'mo')}
                        </span>
                        <span className="text-[10px] font-semibold text-[#5B6B62] dark:text-slate-400">
                          {getAgreementStatusLabel(old.status, lang)}
                        </span>
                      </div>
                      <p className="text-[11px] text-[#5B6B62] dark:text-slate-400 tabular-nums">
                        {bi('অগ্রিম:', 'Adv:')} ৳{old.advanceAmount.toLocaleString('en-US')} ·{' '}
                        {bi('নোটিশ:', 'Notice:')} {old.noticePeriodDays}d ·{' '}
                        {bi('কার্যকর:', 'Eff:')} {formatDisplayDate(old.effectiveFrom, lang)}
                      </p>
                      <p className="text-[10px] text-[#5B6B62] dark:text-slate-400">
                        {bi('ম্যানেজার:', 'Mgr:')} {formatAgreementTimestamp(old.managerConfirmedAtMs, lang)} ·{' '}
                        {bi('সদস্য:', 'Mem:')} {formatAgreementTimestamp(old.memberConfirmedAtMs, lang)}
                      </p>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* Draft / Edit / New Version Modal */}
      {modalMode && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 bg-black/50 p-4 flex items-end sm:items-center justify-center"
        >
          <form
            onSubmit={handleSaveModal}
            className="w-full max-w-lg max-h-[90dvh] overflow-y-auto rounded-2xl bg-white dark:bg-[#141A16] border border-[#E3E9E4] dark:border-[#243028] shadow-soft p-5 space-y-3.5"
          >
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-base font-bold text-[#14201A] dark:text-white">
                {modalMode === 'edit'
                  ? bi('চুক্তির খসড়া সম্পাদনা', 'Edit agreement draft')
                  : modalMode === 'new_version'
                    ? bi(
                        `নতুন ভার্সন (v${(latest?.version ?? 1) + 1})`,
                        `New version (v${(latest?.version ?? 1) + 1})`
                      )
                    : bi('নতুন ডিজিটাল চুক্তি', 'New digital agreement')}
              </h3>
              <button
                type="button"
                onClick={() => setModalMode(null)}
                className="w-8 h-8 rounded-lg hover:bg-gray-100 dark:hover:bg-slate-800 flex items-center justify-center cursor-pointer"
                aria-label={bi('বন্ধ করুন', 'Close')}
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {modalMode === 'new_version' && (
              <p className="rounded-xl bg-[#FFF7ED] dark:bg-orange-950/30 border border-[#FED7AA] dark:border-orange-900 p-2.5 text-xs text-[#9A3412] dark:text-orange-200">
                {bi(
                  'পুরনো ভার্সন সংরক্ষিত থাকবে। নতুন ভার্সনে উভয়পক্ষকে আবার নিশ্চিত করতে হবে।',
                  'The previous version is preserved. Both manager and member must confirm the new version again.'
                )}
              </p>
            )}

            {formError && (
              <div className="rounded-xl bg-red-50 border border-red-200 p-2.5 text-xs text-red-700 font-medium">
                {formError}
              </div>
            )}

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-semibold text-[#14201A] dark:text-slate-200 mb-1">
                  {bi('মাসিক ভাড়া (৳)', 'Monthly rent (৳)')}
                </label>
                <input
                  type="number"
                  min={0}
                  max={1000000}
                  step="any"
                  required
                  value={monthlyRent}
                  onChange={(e) => setMonthlyRent(e.target.value)}
                  className="w-full min-h-[44px] rounded-xl border border-[#E3E9E4] dark:border-[#29362E] bg-[#F7F8F5] dark:bg-[#1B241E] px-3 text-sm tabular-nums text-[#14201A] dark:text-white"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-[#14201A] dark:text-slate-200 mb-1">
                  {bi('অগ্রিম জামানত (৳)', 'Advance deposit (৳)')}
                </label>
                <input
                  type="number"
                  min={0}
                  max={10000000}
                  step="any"
                  required
                  value={advanceAmount}
                  onChange={(e) => setAdvanceAmount(e.target.value)}
                  className="w-full min-h-[44px] rounded-xl border border-[#E3E9E4] dark:border-[#29362E] bg-[#F7F8F5] dark:bg-[#1B241E] px-3 text-sm tabular-nums text-[#14201A] dark:text-white"
                />
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-semibold text-[#14201A] dark:text-slate-200 mb-1">
                  {bi('সিট / রুম', 'Seat / Room')}
                </label>
                <input
                  type="text"
                  maxLength={100}
                  value={seatLabel}
                  onChange={(e) => setSeatLabel(e.target.value)}
                  placeholder={bi('যেমন: রুম ২, সিট B', 'e.g. Room 2, Bed B')}
                  className="w-full min-h-[44px] rounded-xl border border-[#E3E9E4] dark:border-[#29362E] bg-[#F7F8F5] dark:bg-[#1B241E] px-3 text-sm text-[#14201A] dark:text-white"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-[#14201A] dark:text-slate-200 mb-1">
                  {bi('নোটিশ পিরিয়ড (দিন)', 'Notice period (days)')}
                </label>
                <input
                  type="number"
                  min={0}
                  max={90}
                  required
                  value={noticePeriodDays}
                  onChange={(e) => setNoticePeriodDays(e.target.value)}
                  className="w-full min-h-[44px] rounded-xl border border-[#E3E9E4] dark:border-[#29362E] bg-[#F7F8F5] dark:bg-[#1B241E] px-3 text-sm tabular-nums text-[#14201A] dark:text-white"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold text-[#14201A] dark:text-slate-200 mb-1">
                {bi('কার্যকর তারিখ', 'Effective date')}
              </label>
              <input
                type="date"
                required
                value={effectiveFrom}
                onChange={(e) => setEffectiveFrom(e.target.value)}
                className="w-full min-h-[44px] rounded-xl border border-[#E3E9E4] dark:border-[#29362E] bg-[#F7F8F5] dark:bg-[#1B241E] px-3 text-sm tabular-nums text-[#14201A] dark:text-white"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-[#14201A] dark:text-slate-200 mb-1">
                {bi('মিল সিস্টেম', 'Meal system')}
              </label>
              <textarea
                rows={2}
                required
                maxLength={300}
                value={mealSystem}
                onChange={(e) => setMealSystem(e.target.value)}
                className="w-full rounded-xl border border-[#E3E9E4] dark:border-[#29362E] bg-[#F7F8F5] dark:bg-[#1B241E] p-3 text-sm text-[#14201A] dark:text-white"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-[#14201A] dark:text-slate-200 mb-1">
                {bi('মেসের নিয়মাবলি', 'Mess rules')}
              </label>
              <textarea
                rows={4}
                required
                minLength={3}
                maxLength={1500}
                value={rulesText}
                onChange={(e) => setRulesText(e.target.value)}
                className="w-full rounded-xl border border-[#E3E9E4] dark:border-[#29362E] bg-[#F7F8F5] dark:bg-[#1B241E] p-3 text-sm text-[#14201A] dark:text-white"
              />
            </div>

            {modalMode === 'new_version' && (
              <div>
                <label className="block text-xs font-semibold text-[#14201A] dark:text-slate-200 mb-1">
                  {bi('পরিবর্তনের কারণ (ঐচ্ছিক)', 'Change note (optional)')}
                </label>
                <input
                  type="text"
                  maxLength={300}
                  value={changeNote}
                  onChange={(e) => setChangeNote(e.target.value)}
                  placeholder={bi('যেমন: ভাড়া পুনর্নির্ধারণ', 'e.g. Updated rent terms')}
                  className="w-full min-h-[44px] rounded-xl border border-[#E3E9E4] dark:border-[#29362E] bg-[#F7F8F5] dark:bg-[#1B241E] px-3 text-sm text-[#14201A] dark:text-white"
                />
              </div>
            )}

            <div className="flex gap-2 pt-1">
              <button
                type="button"
                disabled={submitting}
                onClick={() => setModalMode(null)}
                className="min-h-[44px] flex-1 rounded-xl border border-[#E3E9E4] dark:border-[#29362E] text-sm font-semibold text-[#5B6B62] dark:text-slate-300 cursor-pointer"
              >
                {bi('বাতিল', 'Cancel')}
              </button>
              <button
                type="submit"
                disabled={submitting}
                className="min-h-[44px] flex-1 rounded-xl bg-[#0B5D3B] hover:bg-[#063D27] text-white text-sm font-bold inline-flex items-center justify-center gap-1.5 disabled:opacity-50 cursor-pointer"
              >
                {submitting && <Loader2 className="w-4 h-4 animate-spin" />}
                <span>{bi('সংরক্ষণ করুন', 'Save')}</span>
              </button>
            </div>
          </form>
        </div>
      )}
    </section>
  );
};
