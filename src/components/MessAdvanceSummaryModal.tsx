import React, { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  BedDouble,
  Check,
  ChevronRight,
  Copy,
  FileEdit,
  Loader2,
  Send,
  Shield,
  Trash2,
  X,
} from 'lucide-react';
import { usePreferences } from '../contexts/PreferencesContext';
import { useToast } from '../contexts/ToastContext';
import { formatTaka } from '../lib/bazarEngine';
import { formatDisplayDate } from '../lib/dateUtils';
import type { MessMember } from '../lib/messService';
import { getAdvanceStatusLabel, type AdvanceSummary } from '../lib/advanceEngine';
import type { ToLetDraftRecord } from '../lib/exitSettlementEngine';
import { updateToLetDraft } from '../lib/exitSettlementService';
import { copyTextToClipboard } from '../lib/reportExporter';
import { getMemberDetailPath } from '../lib/cleanUrl';

interface Props {
  messId: string;
  members: MessMember[];
  advances: AdvanceSummary[];
  toLetDrafts: ToLetDraftRecord[];
  initialTab?: 'advances' | 'tolet';
  onClose: () => void;
}

export const MessAdvanceSummaryModal: React.FC<Props> = ({
  messId,
  members,
  advances,
  toLetDrafts,
  initialTab = 'advances',
  onClose,
}) => {
  const { lang: language, bi } = usePreferences();
  const isEn = language === 'en';
  const { showToast } = useToast();
  const navigate = useNavigate();

  const [tab, setTab] = useState<'advances' | 'tolet'>(initialTab);
  const [editingDraft, setEditingDraft] = useState<ToLetDraftRecord | null>(null);
  const [draftTitle, setDraftTitle] = useState('');
  const [draftNote, setDraftNote] = useState('');
  const [draftRent, setDraftRent] = useState('');
  const [draftDate, setDraftDate] = useState('');
  const [savingDraft, setSavingDraft] = useState(false);

  const memberById = useMemo(
    () => new Map(members.map((m) => [m.id, m])),
    [members]
  );

  const totalAdvanceHeld = useMemo(
    () => advances.reduce((sum, a) => sum + a.totalHeld, 0),
    [advances]
  );

  const startEditDraft = (d: ToLetDraftRecord) => {
    setEditingDraft(d);
    setDraftTitle(d.title);
    setDraftNote(d.note);
    setDraftRent(d.monthlyRentEstimate !== null ? String(d.monthlyRentEstimate) : '');
    setDraftDate(d.availableFrom);
  };

  const handleSaveDraft = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingDraft) return;
    setSavingDraft(true);
    try {
      const rentNum = draftRent.trim() ? Math.max(0, Math.round(Number(draftRent))) : null;
      await updateToLetDraft({
        messId,
        draftId: editingDraft.id,
        title: draftTitle,
        note: draftNote,
        monthlyRentEstimate: Number.isFinite(rentNum ?? NaN) ? rentNum : null,
        availableFrom: draftDate,
      });
      showToast(bi('খসড়া সংরক্ষণ হয়েছে ✓', 'Draft saved ✓'));
      setEditingDraft(null);
    } catch {
      showToast(bi('সংরক্ষণ করা যায়নি', 'Could not save'));
    } finally {
      setSavingDraft(false);
    }
  };

  const handleArchiveDraft = async (draft: ToLetDraftRecord) => {
    setSavingDraft(true);
    try {
      await updateToLetDraft({
        messId,
        draftId: draft.id,
        title: draft.title,
        note: draft.note,
        monthlyRentEstimate: draft.monthlyRentEstimate,
        availableFrom: draft.availableFrom,
        status: 'cancelled',
      });
      showToast(bi('খসড়া সরানো হয়েছে', 'Draft removed'));
    } catch {
      showToast(bi('সরানো যায়নি', 'Could not remove'));
    } finally {
      setSavingDraft(false);
    }
  };

  const handleCopyDraft = async (draft: ToLetDraftRecord) => {
    const lines = [
      draft.title,
      ...(draft.roomName
        ? [`${bi('রুম:', 'Room:')} ${draft.roomName}${draft.bed ? ` (${draft.bed})` : ''}`]
        : []),
      `${bi('খালি হবে:', 'Available from:')} ${formatDisplayDate(draft.availableFrom)}`,
      ...(draft.monthlyRentEstimate !== null
        ? [`${bi('আনুমানিক ভাড়া:', 'Est. rent:')} ${formatTaka(draft.monthlyRentEstimate)}`]
        : []),
      draft.note,
    ];
    const ok = await copyTextToClipboard(lines.join('\n'));
    showToast(
      ok
        ? bi('To-let টেক্সট কপি হয়েছে ✓', 'To-let text copied ✓')
        : bi('কপি করা যায়নি', 'Could not copy')
    );
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/55 flex items-end sm:items-center justify-center p-0 sm:p-4">
      <div className="w-full max-w-lg rounded-t-2xl sm:rounded-2xl bg-white dark:bg-[#141A16] border border-[#E3E9E4] dark:border-[#243028] shadow-xl max-h-[90vh] flex flex-col">
        <div className="flex items-center justify-between gap-2 px-4 py-3 border-b border-[#E3E9E4] dark:border-[#243028]">
          <div>
            <h3 className="text-base font-bold text-[#14201A] dark:text-white">
              {bi('অগ্রিম জামানত ও To-let খসড়া', 'Advance Summary & To-let Drafts')}
            </h3>
            <p className="text-[11px] text-[#5B6B62] dark:text-slate-400">
              {bi('শুধুমাত্র ম্যানেজারের জন্য (হিসাবের বাইরে)', 'Manager only (outside Hisab)')}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl text-[#5B6B62] hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Tab switcher */}
        <div className="px-4 pt-3">
          <div className="grid grid-cols-2 gap-1.5 p-1 rounded-xl bg-[#F7F8F5] dark:bg-[#1B241E] border border-[#E3E9E4] dark:border-[#29362E]">
            <button
              type="button"
              onClick={() => setTab('advances')}
              className={`min-h-[40px] rounded-lg text-xs font-semibold transition flex items-center justify-center gap-1.5 ${
                tab === 'advances'
                  ? 'bg-[#0B5D3B] text-white'
                  : 'text-[#5B6B62] dark:text-slate-300'
              }`}
            >
              <Shield className="w-3.5 h-3.5" />
              {bi('অগ্রিম জামানত', 'Advances')} ({advances.length})
            </button>
            <button
              type="button"
              onClick={() => setTab('tolet')}
              className={`min-h-[40px] rounded-lg text-xs font-semibold transition flex items-center justify-center gap-1.5 ${
                tab === 'tolet'
                  ? 'bg-[#0B5D3B] text-white'
                  : 'text-[#5B6B62] dark:text-slate-300'
              }`}
            >
              <BedDouble className="w-3.5 h-3.5" />
              {bi('To-let খসড়া', 'To-let Drafts')} ({toLetDrafts.length})
            </button>
          </div>
        </div>

        <div className="p-4 overflow-y-auto space-y-3">
          {tab === 'advances' ? (
            <>
              <div className="rounded-2xl bg-[#0B5D3B] text-white p-4">
                <div className="text-xs opacity-90">
                  {bi('মোট অগ্রিম জামানত জমা আছে (হিসাবের বাইরে)', 'Total advance held (outside Hisab)')}
                </div>
                <div className="text-2xl font-bold mt-1 tabular-nums">
                  {formatTaka(totalAdvanceHeld)}
                </div>
                <div className="text-[11px] opacity-80 mt-1">
                  {bi(
                    'মোট ফান্ড বা মাসিক মিল রেটে যুক্ত নয়',
                    'Excluded from Mess Fund and meal rate'
                  )}
                </div>
              </div>

              {advances.length === 0 ? (
                <div className="rounded-2xl border border-[#E3E9E4] dark:border-[#243028] p-5 text-center text-xs text-[#5B6B62] dark:text-slate-400">
                  {bi(
                    'কোনো সদস্যের অগ্রিম জামানত এখনও যুক্ত হয়নি। সদস্যের প্রোফাইল থেকে যোগ করুন।',
                    'No member advance deposits recorded yet. Add from any member profile.'
                  )}
                </div>
              ) : (
                <div className="space-y-2">
                  {advances.map((adv) => {
                    const matchedMember =
                      memberById.get(adv.memberId) ??
                      members.find((m) => m.previousMemberId === adv.memberId);
                    const navId = matchedMember?.id ?? adv.memberId;
                    return (
                      <button
                        key={adv.id}
                        type="button"
                        onClick={() => {
                          onClose();
                          navigate(getMemberDetailPath(navId, members));
                        }}
                        className="w-full min-h-[56px] rounded-xl border border-[#E3E9E4] dark:border-[#243028] bg-[#F7F8F5] dark:bg-[#1B241E] hover:bg-emerald-50/40 dark:hover:bg-[#222E26] px-3.5 py-2.5 flex items-center justify-between gap-2 text-left transition"
                      >
                        <div className="min-w-0">
                          <div className="font-semibold text-sm text-[#14201A] dark:text-white truncate">
                            {matchedMember?.name ?? adv.memberName}
                          </div>
                          <div className="text-[11px] text-[#5B6B62] dark:text-slate-400">
                            {getAdvanceStatusLabel(adv.status, language)} ·{' '}
                            {bi('নেওয়া', 'Orig.')} {formatTaka(adv.originalAmount)}
                            {adv.refundedTotal > 0
                              ? ` · ${bi('ফেরত', 'Ref.')} ${formatTaka(adv.refundedTotal)}`
                              : ''}
                          </div>
                        </div>
                        <div className="shrink-0 flex items-center gap-1.5">
                          <span className="text-sm font-bold text-[#0B5D3B] dark:text-emerald-300 tabular-nums">
                            {formatTaka(adv.totalHeld)}
                          </span>
                          <ChevronRight className="w-4 h-4 text-[#5B6B62]" />
                        </div>
                      </button>
                    );
                  })}
                </div>
              )}
            </>
          ) : editingDraft ? (
            <form onSubmit={handleSaveDraft} className="space-y-3">
              <div>
                <label className="block text-xs font-semibold text-[#14201A] dark:text-slate-200 mb-1">
                  {bi('শিরোনাম', 'Title')}
                </label>
                <input
                  type="text"
                  required
                  maxLength={160}
                  value={draftTitle}
                  onChange={(e) => setDraftTitle(e.target.value)}
                  className="w-full min-h-[44px] rounded-xl border border-[#E3E9E4] dark:border-[#29362E] bg-[#F7F8F5] dark:bg-[#1B241E] px-3 text-sm text-[#14201A] dark:text-white"
                />
              </div>

              <div className="grid grid-cols-2 gap-2.5">
                <div>
                  <label className="block text-xs font-semibold text-[#14201A] dark:text-slate-200 mb-1">
                    {bi('খালি হওয়ার তারিখ', 'Available from')}
                  </label>
                  <input
                    type="date"
                    required
                    value={draftDate}
                    onChange={(e) => setDraftDate(e.target.value)}
                    className="w-full min-h-[44px] rounded-xl border border-[#E3E9E4] dark:border-[#29362E] bg-[#F7F8F5] dark:bg-[#1B241E] px-3 text-sm text-[#14201A] dark:text-white"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-[#14201A] dark:text-slate-200 mb-1">
                    {bi('আনুমানিক সিট ভাড়া (৳)', 'Est. seat rent (৳)')}
                  </label>
                  <input
                    type="number"
                    min={0}
                    max={1000000}
                    value={draftRent}
                    onChange={(e) => setDraftRent(e.target.value)}
                    className="w-full min-h-[44px] rounded-xl border border-[#E3E9E4] dark:border-[#29362E] bg-[#F7F8F5] dark:bg-[#1B241E] px-3 text-sm text-[#14201A] dark:text-white"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-[#14201A] dark:text-slate-200 mb-1">
                  {bi('বিবরণ', 'Note')}
                </label>
                <textarea
                  rows={3}
                  maxLength={500}
                  value={draftNote}
                  onChange={(e) => setDraftNote(e.target.value)}
                  className="w-full rounded-xl border border-[#E3E9E4] dark:border-[#29362E] bg-[#F7F8F5] dark:bg-[#1B241E] p-3 text-sm text-[#14201A] dark:text-white"
                />
              </div>

              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => setEditingDraft(null)}
                  className="min-h-[44px] flex-1 rounded-xl border border-[#E3E9E4] dark:border-[#29362E] text-xs font-semibold text-[#5B6B62] dark:text-slate-300"
                >
                  {bi('ফিরে যান', 'Back')}
                </button>
                <button
                  type="submit"
                  disabled={savingDraft}
                  className="min-h-[44px] flex-1 rounded-xl bg-[#0B5D3B] text-white text-xs font-semibold flex items-center justify-center gap-1.5"
                >
                  {savingDraft ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <Check className="w-4 h-4" />
                  )}
                  {bi('খসড়া সংরক্ষণ', 'Save draft')}
                </button>
              </div>
            </form>
          ) : toLetDrafts.length === 0 ? (
            <div className="rounded-2xl border border-[#E3E9E4] dark:border-[#243028] p-5 text-center text-xs text-[#5B6B62] dark:text-slate-400">
              {bi(
                'কোনো খালি সিটের To-let খসড়া নেই। কোনো সদস্যের প্রস্থান নিশ্চিত করলে খসড়া স্বয়ংক্রিয়ভাবে এখানে তৈরি হবে।',
                'No draft To-let cards yet. When a member exits, a draft card appears here (never auto-published).'
              )}
            </div>
          ) : (
            <div className="space-y-2.5">
              {toLetDrafts.map((d) => (
                <div
                  key={d.id}
                  className="rounded-2xl border border-[#E3E9E4] dark:border-[#243028] bg-[#F7F8F5] dark:bg-[#1B241E] p-3.5 space-y-2"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <span
                        className={`inline-block text-[10px] font-bold uppercase tracking-wide px-2 py-0.5 rounded-full mb-1 ${
                          d.status === 'published'
                            ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300'
                            : 'bg-amber-100 text-amber-900 dark:bg-amber-950/60 dark:text-amber-200'
                        }`}
                      >
                        {d.status === 'published'
                          ? bi('প্রকাশিত', 'Published')
                          : bi('খসড়া · অপ্রকাশিত', 'Draft · Unpublished')}
                      </span>
                      <div className="text-sm font-bold text-[#14201A] dark:text-white">
                        {d.title}
                      </div>
                    </div>
                  </div>
                  <div className="text-xs text-[#5B6B62] dark:text-slate-300 space-y-0.5">
                    {d.roomName && (
                      <div>
                        {bi('রুম/বেড:', 'Room/bed:')} {d.roomName}
                        {d.bed ? ` · ${d.bed}` : ''}
                      </div>
                    )}
                    <div>
                      {bi('খালি হবে:', 'Available:')} {formatDisplayDate(d.availableFrom)}
                      {d.monthlyRentEstimate !== null
                        ? ` · ${bi('আনুমানিক ভাড়া:', 'Est. rent:')} ${formatTaka(d.monthlyRentEstimate)}`
                        : ''}
                    </div>
                    {d.note && <p className="text-[11px] pt-1">{d.note}</p>}
                  </div>
                  {d.status === 'published' && d.publishedPostId ? (
                    <button
                      type="button"
                      onClick={() => {
                        onClose();
                        navigate(`/find-seat/${d.publishedPostId}`);
                      }}
                      className="w-full min-h-[40px] rounded-xl bg-[#0B5D3B] text-white text-xs font-semibold flex items-center justify-center gap-1.5"
                    >
                      <Send className="w-3.5 h-3.5" />
                      {bi('প্রকাশিত পোস্ট দেখুন', 'View published post')}
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={() => {
                        onClose();
                        navigate(
                          `/app/to-let?mess=${encodeURIComponent(messId)}&draft=${encodeURIComponent(d.id)}`
                        );
                      }}
                      className="w-full min-h-[42px] rounded-xl bg-[#F97316] hover:bg-orange-600 text-white text-xs font-bold flex items-center justify-center gap-1.5 transition"
                    >
                      <Send className="w-3.5 h-3.5" />
                      {bi('প্রকাশ করুন', 'Publish')}
                    </button>
                  )}
                  <div className="grid grid-cols-3 gap-1.5 pt-1">
                    <button
                      type="button"
                      onClick={() => handleCopyDraft(d)}
                      className="min-h-[40px] rounded-xl bg-white dark:bg-[#141A16] border border-[#E3E9E4] dark:border-[#29362E] text-[11px] font-semibold text-[#0B5D3B] dark:text-emerald-300 flex items-center justify-center gap-1"
                    >
                      <Copy className="w-3.5 h-3.5" />
                      {bi('কপি', 'Copy')}
                    </button>
                    <button
                      type="button"
                      onClick={() => startEditDraft(d)}
                      className="min-h-[40px] rounded-xl bg-white dark:bg-[#141A16] border border-[#E3E9E4] dark:border-[#29362E] text-[11px] font-semibold text-[#14201A] dark:text-white flex items-center justify-center gap-1"
                    >
                      <FileEdit className="w-3.5 h-3.5" />
                      {bi('এডিট', 'Edit')}
                    </button>
                    <button
                      type="button"
                      onClick={() => handleArchiveDraft(d)}
                      disabled={savingDraft}
                      className="min-h-[40px] rounded-xl bg-white dark:bg-[#141A16] border border-[#E3E9E4] dark:border-[#29362E] text-[11px] font-semibold text-red-600 dark:text-red-400 flex items-center justify-center gap-1"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      {bi('সরান', 'Discard')}
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
