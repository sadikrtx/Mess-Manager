import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Navigate,
  useLocation,
  useNavigate,
  useSearchParams,
} from 'react-router-dom';
import {
  AlertCircle,
  AlertTriangle,
  ArrowLeft,
  BellRing,
  Calendar,
  CalendarClock,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock,
  ExternalLink,
  FileText,
  HelpCircle,
  History,
  Link2,
  Loader2,
  Lock,
  MapPin,
  MessageCircle,
  Pencil,
  Plus,
  Repeat,
  Search,
  Send,
  Sparkles,
  Trash2,
  UserCheck,
  Users,
  Video,
  Vote,
  X,
  XCircle,
} from 'lucide-react';
import { NotificationBell } from '../components/NotificationCentre';
import { OfflineBanner } from '../components/OfflineBanner';
import { useAuth } from '../contexts/AuthContext';
import { useMess } from '../contexts/MessContext';
import { useOfflineSync } from '../contexts/OfflineSyncContext';
import { usePreferences } from '../contexts/PreferencesContext';
import { useToast } from '../contexts/ToastContext';
import {
  addDaysYMD,
  formatDisplayDate,
  formatTimestampDhakaDateTime,
  getTodayDhakaYMD,
  isValidHHMM,
  isValidYMD,
} from '../lib/dateUtils';
import {
  canViewMeeting,
  computeMeetingRsvpSummary,
  ELECTION_MEETING_TEMPLATE_AGENDA_BN,
  ELECTION_MEETING_TEMPLATE_AGENDA_EN,
  formatMeetingCountdown,
  formatMeetingDateTime,
  getActiveAppMembers,
  getManualReminderCooldownRemainingMs,
  getMeetingEffectiveStatus,
  getProviderLabel,
  isMeetingBeforeStart,
  isMeetingInJoinWindow,
  matchesMeetingSearch,
  MEETING_CONSTRAINTS,
  validateMeetingLink,
  validateOptionalMapLink,
  type Meeting,
  type MeetingActionItem,
  type MeetingRecurrence,
  type MeetingRsvpStatus,
  type MeetingScopeChoice,
  type MeetingSuggestion,
  type MeetingType,
} from '../lib/meetingEngine';
import {
  cancelMeetingWithReason,
  createMeetingSchedule,
  decideAgendaSuggestion,
  ensureAutoMeetingReminders,
  markMeetingDone,
  publishOrUpdateMeetingMinutes,
  recordMeetingJoinClick,
  sendManualMeetingReminder,
  submitAgendaSuggestion,
  submitMeetingRsvp,
  subscribeMeetingSuggestions,
  subscribeMessMeetings,
  updateMeetingSchedule,
  updateOfflineMemberMeetingStatus,
} from '../lib/meetingService';
import type { MessMember, MessWithRole } from '../lib/messService';
import { computePollResults, type Poll } from '../lib/pollEngine';
import { subscribeMessPolls } from '../lib/pollService';

type MeetingsTab = 'upcoming' | 'history';

interface MeetingCardProps {
  meeting: Meeting;
  mess: MessWithRole;
  members: ReadonlyArray<MessMember>;
  polls: ReadonlyArray<Poll>;
  viewerUid: string;
  viewerName: string;
  isActiveManager: boolean;
  isOfflineMemberAccount: boolean;
  isOnline: boolean;
  nowMs: number;
  highlighted: boolean;
  onEdit: (meeting: Meeting) => void;
  onCancelOpen: (meeting: Meeting) => void;
  onMinutesOpen: (meeting: Meeting) => void;
  onNavigateChat: () => void;
  onNavigatePoll: (pollId: string) => void;
}

const MeetingCard: React.FC<MeetingCardProps> = ({
  meeting,
  mess,
  members,
  polls,
  viewerUid,
  viewerName,
  isActiveManager,
  isOfflineMemberAccount,
  isOnline,
  nowMs,
  highlighted,
  onEdit,
  onCancelOpen,
  onMinutesOpen,
  onNavigateChat,
  onNavigatePoll,
}) => {
  const { lang, bi } = usePreferences();
  const { showToast } = useToast();

  const [suggestions, setSuggestions] = useState<MeetingSuggestion[]>([]);
  const [showRsvpList, setShowRsvpList] = useState(false);
  const [showSuggestions, setShowSuggestions] = useState(highlighted);
  const [suggestionInput, setSuggestionInput] = useState('');
  const [submittingSug, setSubmittingSug] = useState(false);
  const [decidingSugId, setDecidingSugId] = useState<string | null>(null);
  const [declineNoteMap, setDeclineNoteMap] = useState<Record<string, string>>({});
  const [decliningId, setDecliningId] = useState<string | null>(null);
  const [rsvpBusy, setRsvpBusy] = useState(false);
  const [reminderBusy, setReminderBusy] = useState(false);
  const [doneBusy, setDoneBusy] = useState(false);
  const [offlineBusyId, setOfflineBusyId] = useState<string | null>(null);

  useEffect(() => {
    const unsub = subscribeMeetingSuggestions(
      mess.id,
      meeting.id,
      (items) => setSuggestions(items),
      () => setSuggestions([])
    );
    return unsub;
  }, [mess.id, meeting.id]);

  const effectiveStatus = getMeetingEffectiveStatus(meeting, nowMs);
  const inJoinWindow = isMeetingInJoinWindow(meeting, nowMs);
  const beforeStart = isMeetingBeforeStart(meeting, nowMs);
  const isInvited = meeting.inviteeIds.includes(viewerUid);
  const canSuggestOrRsvp =
    !mess.deactivated &&
    effectiveStatus === 'scheduled' &&
    isInvited &&
    !isOfflineMemberAccount;

  const rsvpSummary = useMemo(
    () => computeMeetingRsvpSummary(meeting, members),
    [meeting, members]
  );

  const myRsvp = meeting.rsvps[viewerUid] ?? null;
  const myJoinedAtMs = meeting.joinClicks[viewerUid] ?? 0;
  const pendingSuggestions = suggestions.filter((s) => s.status === 'pending');

  const linkedPoll = useMemo(
    () =>
      meeting.linkedPollId
        ? polls.find((p) => p.id === meeting.linkedPollId) ?? null
        : null,
    [polls, meeting.linkedPollId]
  );

  const reminderCooldownMs = getManualReminderCooldownRemainingMs(meeting, nowMs);

  const handleRsvp = async (nextStatus: MeetingRsvpStatus) => {
    if (!canSuggestOrRsvp || rsvpBusy || !isOnline) {
      if (!isOnline) showToast(bi('অফলাইনে RSVP পাঠানো যায় না।', 'Cannot RSVP offline.'));
      return;
    }
    setRsvpBusy(true);
    try {
      await submitMeetingRsvp({
        messId: mess.id,
        meeting,
        uid: viewerUid,
        status: nextStatus,
      });
      showToast(bi('আপনার মতামত সংরক্ষিত হয়েছে ✓', 'RSVP saved ✓'));
    } catch (err) {
      showToast(err instanceof Error ? err.message : bi('সমস্যা হয়েছে', 'Failed'));
    } finally {
      setRsvpBusy(false);
    }
  };

  const handleOfflineVerbalStatus = async (
    memberId: string,
    status: MeetingRsvpStatus | null
  ) => {
    if (!isActiveManager || offlineBusyId || !isOnline) return;
    setOfflineBusyId(memberId);
    try {
      await updateOfflineMemberMeetingStatus({
        messId: mess.id,
        meeting,
        memberId,
        status,
      });
    } catch (err) {
      showToast(err instanceof Error ? err.message : bi('সমস্যা হয়েছে', 'Failed'));
    } finally {
      setOfflineBusyId(null);
    }
  };

  const handleJoinClick = () => {
    if (!isInvited || effectiveStatus !== 'scheduled') return;
    void recordMeetingJoinClick({
      messId: mess.id,
      meeting,
      uid: viewerUid,
    });
  };

  const handleSendManualReminder = async () => {
    if (!isActiveManager || reminderBusy || !isOnline || reminderCooldownMs > 0) return;
    setReminderBusy(true);
    try {
      await sendManualMeetingReminder({
        mess,
        members,
        meeting,
        actorUid: viewerUid,
      });
      showToast(bi('আমন্ত্রিত সদস্যদের রিমাইন্ডার পাঠানো হয়েছে ✓', 'Reminder sent to invitees ✓'));
    } catch (err) {
      showToast(err instanceof Error ? err.message : bi('পাঠানো যায়নি', 'Failed'));
    } finally {
      setReminderBusy(false);
    }
  };

  const handleMarkDone = async () => {
    if (!isActiveManager || doneBusy || !isOnline) return;
    setDoneBusy(true);
    try {
      await markMeetingDone({
        messId: mess.id,
        meeting,
        actorUid: viewerUid,
        actorName: viewerName,
      });
      showToast(bi('মিটিং সম্পন্ন হয়েছে ✓', 'Meeting marked done ✓'));
    } catch (err) {
      showToast(err instanceof Error ? err.message : bi('সমস্যা হয়েছে', 'Failed'));
    } finally {
      setDoneBusy(false);
    }
  };

  const handleSuggestAgenda = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canSuggestOrRsvp || !beforeStart || submittingSug || !isOnline) return;
    const text = suggestionInput.trim();
    if (!text) return;
    setSubmittingSug(true);
    try {
      await submitAgendaSuggestion({
        messId: mess.id,
        meetingId: meeting.id,
        authorUid: viewerUid,
        authorName: viewerName,
        text,
      });
      setSuggestionInput('');
      setShowSuggestions(true);
      showToast(bi('এজেন্ডা প্রস্তাব পাঠানো হয়েছে ✓', 'Agenda suggestion sent ✓'));
    } catch (err) {
      showToast(err instanceof Error ? err.message : bi('পাঠানো যায়নি', 'Failed'));
    } finally {
      setSubmittingSug(false);
    }
  };

  const handleDecideSuggestion = async (
    sug: MeetingSuggestion,
    approve: boolean
  ) => {
    if (!isActiveManager || decidingSugId || !isOnline) return;
    setDecidingSugId(sug.id);
    try {
      await decideAgendaSuggestion({
        messId: mess.id,
        meetingId: meeting.id,
        suggestion: sug,
        approve,
        declineNote: approve ? undefined : declineNoteMap[sug.id] ?? '',
        actorUid: viewerUid,
        actorName: viewerName,
      });
      setDecliningId(null);
      showToast(
        approve
          ? bi('এজেন্ডায় যোগ হয়েছে ✓', 'Added to agenda ✓')
          : bi('প্রস্তাব প্রত্যাখ্যাত হয়েছে', 'Suggestion declined')
      );
    } catch (err) {
      showToast(err instanceof Error ? err.message : bi('সিদ্ধান্ত নেওয়া যায়নি', 'Failed'));
    } finally {
      setDecidingSugId(null);
    }
  };

  const hasPublishedMinutes = Boolean(meeting.minutes?.publishedAt);
  const canOpenMinutesButton =
    isActiveManager &&
    effectiveStatus !== 'cancelled' &&
    (inJoinWindow || !beforeStart || effectiveStatus === 'done' || hasPublishedMinutes);

  return (
    <article
      id={`meeting-${meeting.id}`}
      className={`rounded-2xl bg-white shadow-soft p-4 sm:p-5 space-y-4 transition-colors ${
        highlighted
          ? 'border-2 border-[#0B5D3B]'
          : effectiveStatus === 'cancelled'
            ? 'border border-[#E3E9E4] opacity-90'
            : inJoinWindow
              ? 'border-2 border-[#F97316]'
              : 'border border-[#E3E9E4]'
      }`}
    >
      {/* Top Status & Meta Badges */}
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0 space-y-1.5">
          <div className="flex flex-wrap items-center gap-1.5">
            {effectiveStatus === 'cancelled' ? (
              <span className="inline-flex items-center gap-1 rounded-full bg-[#FEF2F2] text-[#B91C1C] px-2.5 py-0.5 text-[11px] font-bold">
                <XCircle className="w-3 h-3" />
                {bi('বাতিল', 'Cancelled')}
              </span>
            ) : effectiveStatus === 'done' ? (
              <span className="inline-flex items-center gap-1 rounded-full bg-[#F1F5F2] text-[#5B6B62] px-2.5 py-0.5 text-[11px] font-bold">
                <CheckCircle2 className="w-3 h-3" />
                {bi('সম্পন্ন', 'Completed')}
              </span>
            ) : inJoinWindow ? (
              <span className="inline-flex items-center gap-1 rounded-full bg-[#FFF7ED] border border-[#F97316]/40 text-[#C2410C] px-2.5 py-0.5 text-[11px] font-bold">
                <Clock className="w-3 h-3" />
                {formatMeetingCountdown(meeting.startsAtMs, meeting.endsAtMs, nowMs, lang)}
              </span>
            ) : (
              <span className="inline-flex items-center gap-1 rounded-full bg-[#EAF4EE] text-[#0B5D3B] px-2.5 py-0.5 text-[11px] font-bold tabular-nums">
                <Clock className="w-3 h-3" />
                {formatMeetingCountdown(meeting.startsAtMs, meeting.endsAtMs, nowMs, lang)}
              </span>
            )}

            <span className="inline-flex items-center gap-1 rounded-full bg-[#F7F8F5] border border-[#E3E9E4] text-[#14201A] px-2.5 py-0.5 text-[11px] font-bold">
              {meeting.type === 'online' ? (
                <>
                  <Video className="w-3 h-3 text-[#0B5D3B]" />
                  {getProviderLabel(meeting.provider, lang)}
                </>
              ) : (
                <>
                  <MapPin className="w-3 h-3 text-[#F97316]" />
                  {bi('সরাসরি', 'In-person')}
                </>
              )}
            </span>

            {meeting.seriesId && meeting.seriesIndex && meeting.seriesTotal && (
              <span className="inline-flex items-center gap-1 rounded-full bg-[#F1F5F2] text-[#5B6B62] px-2 py-0.5 text-[11px] font-bold tabular-nums">
                <Repeat className="w-3 h-3" />
                {meeting.recurrence === 'weekly'
                  ? bi(`সাপ্তাহিক ${meeting.seriesIndex}/${meeting.seriesTotal}`, `Weekly ${meeting.seriesIndex}/${meeting.seriesTotal}`)
                  : bi(`মাসিক ${meeting.seriesIndex}/${meeting.seriesTotal}`, `Monthly ${meeting.seriesIndex}/${meeting.seriesTotal}`)}
              </span>
            )}

            {meeting.inviteeMode === 'selected' && (
              <span className="inline-flex items-center gap-1 rounded-full bg-[#FFF7ED] text-[#C2410C] px-2 py-0.5 text-[11px] font-bold">
                <Lock className="w-3 h-3" />
                {bi(`নির্বাচিত ${meeting.inviteeIds.length} জন`, `${meeting.inviteeIds.length} invited`)}
              </span>
            )}
          </div>

          <h3 className="text-base sm:text-lg font-bold text-[#14201A] leading-snug">
            {meeting.title}
          </h3>

          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs font-semibold text-[#5B6B62] tabular-nums">
            <span className="inline-flex items-center gap-1">
              <Calendar className="w-3.5 h-3.5 text-[#0B5D3B]" />
              {formatMeetingDateTime(meeting, lang)}
            </span>
            <span>
              · {meeting.durationMinutes} {bi('মিনিট', 'min')}
            </span>
            <span>
              · {bi(`আমন্ত্রিত ${meeting.inviteeIds.length} জন`, `${meeting.inviteeIds.length} invited`)}
            </span>
          </div>
        </div>

        {/* Manager Quick Controls */}
        {isActiveManager && effectiveStatus === 'scheduled' && !mess.deactivated && (
          <div className="flex items-center gap-1 shrink-0">
            <button
              type="button"
              onClick={() => onEdit(meeting)}
              aria-label={bi('এডিট করুন', 'Edit meeting')}
              className="min-w-[40px] min-h-[40px] rounded-xl border border-[#E3E9E4] hover:border-[#0B5D3B] text-[#14201A] flex items-center justify-center cursor-pointer"
            >
              <Pencil className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={() => onCancelOpen(meeting)}
              aria-label={bi('বাতিল করুন', 'Cancel meeting')}
              className="min-w-[40px] min-h-[40px] rounded-xl border border-[#E3E9E4] hover:border-[#B91C1C] text-[#B91C1C] flex items-center justify-center cursor-pointer"
            >
              <XCircle className="w-4 h-4" />
            </button>
          </div>
        )}
      </div>

      {/* Cancel Reason Banner */}
      {effectiveStatus === 'cancelled' && meeting.cancelReason && (
        <div className="rounded-xl bg-[#FEF2F2] border border-[#FECACA] px-3.5 py-2.5 text-xs text-[#991B1B] font-medium">
          <span className="font-bold">{bi('বাতিলের কারণ: ', 'Cancellation reason: ')}</span>
          {meeting.cancelReason}
        </div>
      )}

      {/* Location / Join Call Section */}
      {effectiveStatus !== 'cancelled' && (
        <div className="rounded-xl bg-[#F7F8F5] border border-[#E3E9E4] p-3.5 space-y-2.5">
          {meeting.type === 'online' ? (
            <>
              <div className="flex items-center justify-between gap-2 text-xs">
                <span className="font-bold text-[#14201A] flex items-center gap-1.5">
                  <Link2 className="w-3.5 h-3.5 text-[#0B5D3B]" />
                  {getProviderLabel(meeting.provider, lang)} {bi('কল লিংক', 'call link')}
                </span>
                {myJoinedAtMs > 0 && (
                  <span className="inline-flex items-center gap-1 rounded-full bg-[#EAF4EE] text-[#0B5D3B] px-2 py-0.5 text-[11px] font-bold">
                    <UserCheck className="w-3 h-3" />
                    {bi('যোগ দিয়েছেন বলে ধরা হয়েছে', 'Marked as joined')}
                  </span>
                )}
              </div>

              {inJoinWindow && meeting.meetingLink ? (
                <a
                  href={meeting.meetingLink}
                  target="_blank"
                  rel="noopener noreferrer"
                  onClick={handleJoinClick}
                  className="w-full min-h-[48px] rounded-xl bg-[#0B5D3B] hover:bg-[#063D27] text-white font-bold text-sm px-4 py-3 flex items-center justify-center gap-2 transition-colors cursor-pointer shadow-sm"
                >
                  <Video className="w-4 h-4" />
                  <span>{bi('মিটিংয়ে যোগ দিন', 'Join meeting')}</span>
                  <ExternalLink className="w-4 h-4 opacity-85" />
                </a>
              ) : meeting.meetingLink ? (
                <div className="space-y-1.5">
                  <p className="text-xs text-[#5B6B62] font-medium">
                    {effectiveStatus === 'scheduled'
                      ? bi(
                          'শুরুর ১৫ মিনিট আগে "মিটিংয়ে যোগ দিন" বাটন সক্রিয় হবে। লিংক নতুন ট্যাবে বাইরের অ্যাপে খুলবে।',
                          '"Join meeting" unlocks 15 minutes before start and opens in an external app.'
                        )
                      : bi('এই মিটিংয়ের সময় শেষ হয়েছে।', 'This meeting window has ended.')}
                  </p>
                  {isActiveManager && effectiveStatus === 'scheduled' && (
                    <a
                      href={meeting.meetingLink}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1.5 text-xs font-bold text-[#0B5D3B] hover:underline break-all"
                    >
                      <ExternalLink className="w-3.5 h-3.5 shrink-0" />
                      <span className="truncate max-w-[260px] sm:max-w-sm">
                        {meeting.meetingLink}
                      </span>
                    </a>
                  )}
                </div>
              ) : null}
            </>
          ) : (
            <div className="space-y-2">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <div className="text-xs font-bold text-[#5B6B62]">
                    {bi('মিটিংয়ের স্থান', 'Meeting place')}
                  </div>
                  <div className="text-sm font-bold text-[#14201A] break-words">
                    {meeting.place}
                  </div>
                </div>
                {myJoinedAtMs > 0 && (
                  <span className="inline-flex items-center gap-1 rounded-full bg-[#EAF4EE] text-[#0B5D3B] px-2 py-0.5 text-[11px] font-bold shrink-0">
                    <UserCheck className="w-3 h-3" />
                    {bi('যোগ দিয়েছেন বলে ধরা হয়েছে', 'Marked as joined')}
                  </span>
                )}
              </div>

              <div className="flex flex-wrap gap-2">
                {meeting.mapLink && (
                  <a
                    href={meeting.mapLink}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="min-h-[44px] px-3.5 rounded-xl bg-white border border-[#E3E9E4] hover:border-[#0B5D3B] text-xs font-bold text-[#0B5D3B] inline-flex items-center gap-1.5"
                  >
                    <MapPin className="w-4 h-4 text-[#F97316]" />
                    <span>{bi('ম্যাপ দেখুন', 'Open map')}</span>
                    <ExternalLink className="w-3.5 h-3.5" />
                  </a>
                )}

                {inJoinWindow && isInvited && myJoinedAtMs === 0 && (
                  <button
                    type="button"
                    onClick={handleJoinClick}
                    className="min-h-[44px] px-4 rounded-xl bg-[#0B5D3B] hover:bg-[#063D27] text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <UserCheck className="w-4 h-4" />
                    <span>{bi('মিটিংয়ে যোগ দিলাম', 'Check in / Joining')}</span>
                  </button>
                )}
              </div>
            </div>
          )}
        </div>
      )}

      {/* Linked Poll Card */}
      {linkedPoll && (
        <button
          type="button"
          onClick={() => onNavigatePoll(linkedPoll.id)}
          className="w-full rounded-xl bg-[#FFFBF5] border border-[#F97316]/35 hover:border-[#F97316] p-3 text-left flex items-center justify-between gap-3 transition-colors cursor-pointer"
        >
          <div className="flex items-center gap-2.5 min-w-0">
            <span className="w-8 h-8 rounded-lg bg-[#FFF7ED] text-[#F97316] flex items-center justify-center shrink-0">
              <Vote className="w-4 h-4" />
            </span>
            <div className="min-w-0">
              <div className="text-[11px] font-bold text-[#C2410C]">
                {linkedPoll.type === 'election'
                  ? bi('সংযুক্ত ম্যানেজার নির্বাচন ভোট', 'Linked manager election poll')
                  : bi('সংযুক্ত ভোট', 'Linked poll')}
              </div>
              <div className="text-xs sm:text-sm font-bold text-[#14201A] truncate">
                {linkedPoll.question}
              </div>
            </div>
          </div>
          <ExternalLink className="w-4 h-4 text-[#F97316] shrink-0" />
        </button>
      )}

      {/* Agenda List */}
      {meeting.agenda.length > 0 && (
        <div className="space-y-2">
          <div className="text-xs font-bold text-[#5B6B62] uppercase tracking-wide">
            {bi('আলোচ্য বিষয় (এজেন্ডা)', 'Agenda')}
          </div>
          <ol className="space-y-1.5">
            {meeting.agenda.map((item, idx) => (
              <li
                key={item.id}
                className="flex items-start gap-2 text-xs sm:text-sm text-[#14201A]"
              >
                <span className="w-5 h-5 rounded-full bg-[#EAF4EE] text-[#0B5D3B] font-bold text-[11px] flex items-center justify-center shrink-0 mt-0.5 tabular-nums">
                  {idx + 1}
                </span>
                <div className="min-w-0 flex-1">
                  <span className="font-medium break-words">{item.text}</span>
                  {item.suggestedByName && (
                    <span className="ml-1.5 inline-block rounded-full bg-[#FFF7ED] text-[#C2410C] px-2 py-0.5 text-[10px] font-bold">
                      {bi(`প্রস্তাব: ${item.suggestedByName}`, `Suggested: ${item.suggestedByName}`)}
                    </span>
                  )}
                </div>
              </li>
            ))}
          </ol>
        </div>
      )}

      {/* RSVP Buttons (for invited active app members before/during scheduled meeting) */}
      {canSuggestOrRsvp && (
        <div className="space-y-2">
          <div className="text-xs font-bold text-[#5B6B62]">
            {bi('আপনি কি মিটিংয়ে থাকবেন? (RSVP)', 'Your RSVP')}
          </div>
          <div className="grid grid-cols-3 gap-2">
            {(
              [
                {
                  key: 'going',
                  bn: 'আসবো',
                  en: 'Going',
                  activeCls: 'bg-[#0B5D3B] text-white border-[#0B5D3B]',
                },
                {
                  key: 'maybe',
                  bn: 'নিশ্চিত না',
                  en: 'Maybe',
                  activeCls: 'bg-[#FFF7ED] text-[#C2410C] border-[#F97316]',
                },
                {
                  key: 'not_going',
                  bn: 'আসতে পারবো না',
                  en: 'Can’t go',
                  activeCls: 'bg-[#FEF2F2] text-[#B91C1C] border-[#B91C1C]',
                },
              ] as const
            ).map((opt) => {
              const selected = myRsvp === opt.key;
              return (
                <button
                  key={opt.key}
                  type="button"
                  disabled={rsvpBusy}
                  onClick={() => void handleRsvp(opt.key)}
                  className={`min-h-[48px] px-2 rounded-xl border text-xs font-bold transition-colors cursor-pointer disabled:opacity-60 ${
                    selected
                      ? opt.activeCls
                      : 'bg-white text-[#14201A] border-[#E3E9E4] hover:border-[#0B5D3B]/45'
                  }`}
                >
                  {selected ? '✓ ' : ''}
                  {bi(opt.bn, opt.en)}
                </button>
              );
            })}
          </div>
        </div>
      )}

      {/* RSVP & Join Attendance Hint Summary */}
      <div className="border-t border-[#E3E9E4] pt-3 space-y-2.5">
        <button
          type="button"
          onClick={() => setShowRsvpList((prev) => !prev)}
          className="w-full flex items-center justify-between gap-2 text-left cursor-pointer min-h-[36px]"
        >
          <div className="flex flex-wrap items-center gap-2 text-xs font-bold tabular-nums">
            <span className="text-[#0B5D3B]">
              {bi(`আসবে ${rsvpSummary.goingMembers.length}`, `Going ${rsvpSummary.goingMembers.length}`)}
            </span>
            <span className="text-[#C2410C]">
              · {bi(`নিশ্চিত না ${rsvpSummary.maybeMembers.length}`, `Maybe ${rsvpSummary.maybeMembers.length}`)}
            </span>
            <span className="text-[#B91C1C]">
              · {bi(`আসবে না ${rsvpSummary.notGoingMembers.length}`, `No ${rsvpSummary.notGoingMembers.length}`)}
            </span>
            {rsvpSummary.joinClickCount > 0 && (
              <span className="text-[#5B6B62]">
                · {bi(`যোগ ক্লিক ${rsvpSummary.joinClickCount}`, `Join clicks ${rsvpSummary.joinClickCount}`)}
              </span>
            )}
          </div>
          {showRsvpList ? (
            <ChevronUp className="w-4 h-4 text-[#5B6B62] shrink-0" />
          ) : (
            <ChevronDown className="w-4 h-4 text-[#5B6B62] shrink-0" />
          )}
        </button>

        {showRsvpList && (
          <div className="rounded-xl bg-[#F7F8F5] border border-[#E3E9E4] p-3 space-y-2.5 text-xs">
            {rsvpSummary.goingMembers.length > 0 && (
              <div>
                <span className="font-bold text-[#0B5D3B]">
                  {bi('আসবে: ', 'Going: ')}
                </span>
                <span className="text-[#14201A]">
                  {rsvpSummary.goingMembers.map((m) => m.name).join(', ')}
                </span>
              </div>
            )}
            {rsvpSummary.maybeMembers.length > 0 && (
              <div>
                <span className="font-bold text-[#C2410C]">
                  {bi('নিশ্চিত না: ', 'Maybe: ')}
                </span>
                <span className="text-[#14201A]">
                  {rsvpSummary.maybeMembers.map((m) => m.name).join(', ')}
                </span>
              </div>
            )}
            {rsvpSummary.notGoingMembers.length > 0 && (
              <div>
                <span className="font-bold text-[#B91C1C]">
                  {bi('আসতে পারবে না: ', 'Cannot go: ')}
                </span>
                <span className="text-[#14201A]">
                  {rsvpSummary.notGoingMembers.map((m) => m.name).join(', ')}
                </span>
              </div>
            )}
            {rsvpSummary.pendingMembers.length > 0 && (
              <div>
                <span className="font-bold text-[#5B6B62]">
                  {bi('এখনো জানাননি: ', 'Pending: ')}
                </span>
                <span className="text-[#5B6B62]">
                  {rsvpSummary.pendingMembers.map((m) => m.name).join(', ')}
                </span>
              </div>
            )}

            {/* Offline Members Roster + Manager Verbal Mark */}
            {rsvpSummary.offlineMembers.length > 0 && (
              <div className="pt-2 border-t border-[#E3E9E4] space-y-1.5">
                <div className="font-bold text-[#5B6B62]">
                  {bi('অফলাইন সদস্য (মৌখিক মতামত)', 'Offline members (verbal RSVP)')}
                </div>
                {rsvpSummary.offlineMembers.map(({ member, verbalStatus }) => (
                  <div
                    key={member.id}
                    className="flex flex-wrap items-center justify-between gap-2 bg-white rounded-lg border border-[#E3E9E4] px-2.5 py-1.5"
                  >
                    <div className="flex items-center gap-1.5 min-w-0">
                      <span className="font-bold text-[#14201A] truncate">
                        {member.name}
                      </span>
                      <span className="rounded-full bg-[#F1F5F2] text-[#5B6B62] px-1.5 py-0.5 text-[10px] font-bold">
                        {bi('অফলাইন', 'Offline')}
                      </span>
                    </div>
                    {isActiveManager && effectiveStatus === 'scheduled' ? (
                      <div className="flex items-center gap-1">
                        {(
                          [
                            { k: 'going', bn: 'আসবে', en: 'Yes' },
                            { k: 'maybe', bn: 'হয়তো', en: 'Maybe' },
                            { k: 'not_going', bn: 'না', en: 'No' },
                          ] as const
                        ).map((opt) => (
                          <button
                            key={opt.k}
                            type="button"
                            disabled={offlineBusyId === member.id}
                            onClick={() =>
                              void handleOfflineVerbalStatus(
                                member.id,
                                verbalStatus === opt.k ? null : opt.k
                              )
                            }
                            className={`px-2 py-1 rounded-md text-[11px] font-bold border cursor-pointer ${
                              verbalStatus === opt.k
                                ? 'bg-[#0B5D3B] text-white border-[#0B5D3B]'
                                : 'bg-white text-[#5B6B62] border-[#E3E9E4]'
                            }`}
                          >
                            {bi(opt.bn, opt.en)}
                          </button>
                        ))}
                      </div>
                    ) : verbalStatus ? (
                      <span className="font-bold text-[#0B5D3B]">
                        {verbalStatus === 'going'
                          ? bi('আসবে (মৌখিক)', 'Going (verbal)')
                          : verbalStatus === 'maybe'
                            ? bi('নিশ্চিত না', 'Maybe')
                            : bi('আসবে না', 'Not going')}
                      </span>
                    ) : null}
                  </div>
                ))}
              </div>
            )}

            {rsvpSummary.joinClickCount > 0 && (
              <p className="text-[11px] text-[#5B6B62]">
                {bi(
                  'নোট: "যোগ ক্লিক" কেবল লিংক খোলার হিসাব ("যোগ দিয়েছেন বলে ধরা হয়েছে"), এটি যাচাইকৃত উপস্থিতি নয়।',
                  'Note: Join clicks record link opens ("marked as joined"), not verified attendance.'
                )}
              </p>
            )}
          </div>
        )}
      </div>

      {/* Agenda Suggestions Drawer / Toggle */}
      {(beforeStart || suggestions.length > 0) && effectiveStatus !== 'cancelled' && (
        <div className="border-t border-[#E3E9E4] pt-3 space-y-2.5">
          <button
            type="button"
            onClick={() => setShowSuggestions((prev) => !prev)}
            className="w-full flex items-center justify-between gap-2 text-xs font-bold text-[#0B5D3B] cursor-pointer min-h-[34px]"
          >
            <span className="flex items-center gap-1.5">
              <Sparkles className="w-3.5 h-3.5" />
              {bi('এজেন্ডা প্রস্তাব', 'Agenda suggestions')}
              {pendingSuggestions.length > 0 && (
                <span className="rounded-full bg-[#F97316] text-white px-2 py-0.5 text-[10px] font-bold tabular-nums">
                  {pendingSuggestions.length}
                </span>
              )}
            </span>
            {showSuggestions ? (
              <ChevronUp className="w-4 h-4 text-[#5B6B62]" />
            ) : (
              <ChevronDown className="w-4 h-4 text-[#5B6B62]" />
            )}
          </button>

          {showSuggestions && (
            <div className="space-y-2.5">
              {suggestions.map((sug) => (
                <div
                  key={sug.id}
                  className="rounded-xl bg-[#F7F8F5] border border-[#E3E9E4] p-3 space-y-2 text-xs"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <span className="font-bold text-[#14201A]">
                        {sug.authorName}:{' '}
                      </span>
                      <span className="text-[#14201A] break-words">{sug.text}</span>
                    </div>
                    <span
                      className={`shrink-0 rounded-full px-2 py-0.5 text-[10px] font-bold ${
                        sug.status === 'approved'
                          ? 'bg-[#EAF4EE] text-[#0B5D3B]'
                          : sug.status === 'declined'
                            ? 'bg-[#FEF2F2] text-[#B91C1C]'
                            : 'bg-[#FFF7ED] text-[#C2410C]'
                      }`}
                    >
                      {sug.status === 'approved'
                        ? bi('অনুমোদিত', 'Approved')
                        : sug.status === 'declined'
                          ? bi('প্রত্যাখ্যাত', 'Declined')
                          : bi('অপেক্ষমাণ', 'Pending')}
                    </span>
                  </div>

                  {sug.status === 'declined' && sug.declineNote && (
                    <div className="text-[11px] text-[#B91C1C]">
                      {bi('নোট: ', 'Note: ')}
                      {sug.declineNote}
                    </div>
                  )}

                  {isActiveManager && sug.status === 'pending' && !mess.deactivated && (
                    <div className="space-y-2">
                      {decliningId === sug.id && (
                        <input
                          type="text"
                          value={declineNoteMap[sug.id] ?? ''}
                          onChange={(e) =>
                            setDeclineNoteMap((prev) => ({
                              ...prev,
                              [sug.id]: e.target.value,
                            }))
                          }
                          maxLength={MEETING_CONSTRAINTS.DECLINE_NOTE_MAX}
                          placeholder={bi(
                            'ঐচ্ছিক নোট লিখুন...',
                            'Optional decline note...'
                          )}
                          className="w-full min-h-[40px] rounded-lg border border-[#E3E9E4] bg-white px-2.5 text-xs text-[#14201A]"
                        />
                      )}
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          disabled={decidingSugId === sug.id}
                          onClick={() => void handleDecideSuggestion(sug, true)}
                          className="min-h-[38px] px-3 rounded-lg bg-[#0B5D3B] text-white font-bold inline-flex items-center gap-1 cursor-pointer disabled:opacity-60"
                        >
                          <Check className="w-3.5 h-3.5" />
                          {bi('এজেন্ডায় যোগ করুন', 'Approve')}
                        </button>
                        {decliningId === sug.id ? (
                          <button
                            type="button"
                            disabled={decidingSugId === sug.id}
                            onClick={() => void handleDecideSuggestion(sug, false)}
                            className="min-h-[38px] px-3 rounded-lg bg-[#B91C1C] text-white font-bold cursor-pointer disabled:opacity-60"
                          >
                            {bi('প্রত্যাখ্যান নিশ্চিত করুন', 'Confirm decline')}
                          </button>
                        ) : (
                          <button
                            type="button"
                            onClick={() => setDecliningId(sug.id)}
                            className="min-h-[38px] px-3 rounded-lg border border-[#E3E9E4] bg-white text-[#B91C1C] font-bold cursor-pointer"
                          >
                            {bi('প্রত্যাখ্যান', 'Decline')}
                          </button>
                        )}
                      </div>
                    </div>
                  )}
                </div>
              ))}

              {canSuggestOrRsvp && beforeStart && (
                <form onSubmit={handleSuggestAgenda} className="flex gap-2">
                  <input
                    type="text"
                    value={suggestionInput}
                    onChange={(e) => setSuggestionInput(e.target.value)}
                    maxLength={MEETING_CONSTRAINTS.SUGGESTION_MAX}
                    placeholder={bi(
                      'এজেন্ডায় নতুন বিষয় প্রস্তাব করুন...',
                      'Suggest an agenda point...'
                    )}
                    className="flex-1 min-h-[44px] rounded-xl border border-[#E3E9E4] bg-[#F7F8F5] px-3 text-xs sm:text-sm text-[#14201A] focus:outline-none focus:border-[#0B5D3B]"
                  />
                  <button
                    type="submit"
                    disabled={submittingSug || !suggestionInput.trim()}
                    className="min-h-[44px] px-3.5 rounded-xl bg-[#0B5D3B] hover:bg-[#063D27] text-white font-bold text-xs inline-flex items-center gap-1 cursor-pointer disabled:opacity-50"
                  >
                    {submittingSug ? (
                      <Loader2 className="w-4 h-4 animate-spin" />
                    ) : (
                      <Send className="w-4 h-4" />
                    )}
                    <span>{bi('পাঠান', 'Send')}</span>
                  </button>
                </form>
              )}
            </div>
          )}
        </div>
      )}

      {/* Published Minutes Read-Only Block */}
      {meeting.minutes &&
        (meeting.minutes.publishedAt ||
          (isActiveManager &&
            (meeting.minutes.decisions.length > 0 ||
              meeting.minutes.actions.length > 0))) && (
          <div className="rounded-xl bg-[#EAF4EE]/60 border border-[#0B5D3B]/25 p-3.5 space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 text-xs font-bold text-[#0B5D3B]">
                <FileText className="w-4 h-4" />
                <span>{bi('মিটিংয়ের সিদ্ধান্ত', 'Meeting minutes')}</span>
                {!meeting.minutes.publishedAt && (
                  <span className="rounded-full bg-[#FFF7ED] text-[#C2410C] px-2 py-0.5 text-[10px]">
                    {bi('খসড়া (শুধু ম্যানেজার)', 'Draft')}
                  </span>
                )}
              </div>
              {meeting.minutes.publishedAt && (
                <span className="text-[11px] font-medium text-[#5B6B62]">
                  {formatTimestampDhakaDateTime(meeting.minutes.publishedAt, lang)}
                </span>
              )}
            </div>

            {meeting.minutes.decisions.length > 0 && (
              <ul className="space-y-1 text-xs sm:text-sm text-[#14201A] list-disc pl-5">
                {meeting.minutes.decisions.map((d, idx) => (
                  <li key={idx} className="break-words font-medium">
                    {d}
                  </li>
                ))}
              </ul>
            )}

            {meeting.minutes.actions.length > 0 && (
              <div className="space-y-1.5 pt-1">
                <div className="text-[11px] font-bold text-[#5B6B62]">
                  {bi('করণীয় (কে / কী / কবে)', 'Action items')}
                </div>
                {meeting.minutes.actions.map((act) => (
                  <div
                    key={act.id}
                    className="rounded-lg bg-white border border-[#E3E9E4] px-2.5 py-2 text-xs flex flex-wrap items-center justify-between gap-1.5"
                  >
                    <div className="min-w-0">
                      <span className="font-bold text-[#0B5D3B]">
                        {act.assigneeName}:{' '}
                      </span>
                      <span className="text-[#14201A] break-words">{act.task}</span>
                    </div>
                    {act.dueDate && (
                      <span className="rounded-full bg-[#FFF7ED] text-[#C2410C] px-2 py-0.5 text-[10px] font-bold tabular-nums">
                        {formatDisplayDate(act.dueDate, lang)}
                      </span>
                    )}
                  </div>
                ))}
              </div>
            )}

            {meeting.minutes.linkedPollSummary && (
              <div className="rounded-lg bg-white border border-[#E3E9E4] px-2.5 py-2 text-xs text-[#14201A]">
                <span className="font-bold text-[#C2410C]">
                  {bi('সংযুক্ত ভোটের ফলাফল: ', 'Linked poll result: ')}
                </span>
                {meeting.minutes.linkedPollSummary}
              </div>
            )}

            {hasPublishedMinutes && (
              <button
                type="button"
                onClick={onNavigateChat}
                className="min-h-[42px] px-3.5 rounded-xl bg-white border border-[#0B5D3B]/35 hover:border-[#0B5D3B] text-xs font-bold text-[#0B5D3B] inline-flex items-center gap-1.5 cursor-pointer"
              >
                <MessageCircle className="w-4 h-4" />
                <span>{bi('চ্যাটে আলোচনা করুন', 'Discuss in chat')}</span>
              </button>
            )}
          </div>
        )}

      {/* Manager Bottom Action Row: Reminder / Mark Done / Write-Edit Minutes */}
      {isActiveManager && effectiveStatus !== 'cancelled' && !mess.deactivated && (
        <div className="flex flex-wrap items-center gap-2 pt-1">
          {effectiveStatus === 'scheduled' && (
            <button
              type="button"
              disabled={reminderBusy || reminderCooldownMs > 0}
              onClick={() => void handleSendManualReminder()}
              className="min-h-[44px] px-3.5 rounded-xl border border-[#E3E9E4] hover:border-[#0B5D3B] text-xs font-bold text-[#14201A] inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-55"
            >
              {reminderBusy ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <BellRing className="w-4 h-4 text-[#F97316]" />
              )}
              <span>
                {reminderCooldownMs > 0
                  ? bi(
                      `রিমাইন্ডার (${Math.ceil(reminderCooldownMs / 60_000)}মি)`,
                      `Reminder (${Math.ceil(reminderCooldownMs / 60_000)}m)`
                    )
                  : bi('মনে করিয়ে দিন', 'Send reminder')}
              </span>
            </button>
          )}

          {effectiveStatus === 'scheduled' && !beforeStart && (
            <button
              type="button"
              disabled={doneBusy}
              onClick={() => void handleMarkDone()}
              className="min-h-[44px] px-3.5 rounded-xl border border-[#E3E9E4] hover:border-[#0B5D3B] text-xs font-bold text-[#0B5D3B] inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
            >
              <CheckCircle2 className="w-4 h-4" />
              <span>{bi('সম্পন্ন করুন', 'Mark done')}</span>
            </button>
          )}

          {canOpenMinutesButton && (
            <button
              type="button"
              onClick={() => onMinutesOpen(meeting)}
              className="min-h-[44px] px-3.5 rounded-xl bg-[#0B5D3B] hover:bg-[#063D27] text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
            >
              <FileText className="w-4 h-4" />
              <span>
                {hasPublishedMinutes
                  ? bi('সিদ্ধান্ত এডিট করুন', 'Edit minutes')
                  : bi('সিদ্ধান্ত লিখুন', 'Write minutes')}
              </span>
            </button>
          )}
        </div>
      )}
    </article>
  );
};

export const MeetingsPage: React.FC = () => {
  const { user, profile, authReady } = useAuth();
  const { selectedMess, members, messesLoading, membersLoading } = useMess();
  const { isOnline } = useOfflineSync();
  const { lang, bi, t } = usePreferences();
  const { showToast } = useToast();
  const navigate = useNavigate();
  const location = useLocation();
  const [searchParams] = useSearchParams();

  const [tab, setTab] = useState<MeetingsTab>('upcoming');
  const [searchQuery, setSearchQuery] = useState('');
  const [meetings, setMeetings] = useState<Meeting[]>([]);
  const [meetingsReady, setMeetingsReady] = useState(false);
  const [polls, setPolls] = useState<Poll[]>([]);
  const [nowMs, setNowMs] = useState<number>(() => Date.now());

  // Schedule / Edit modal
  const [scheduleOpen, setScheduleOpen] = useState(false);
  const [editingMeeting, setEditingMeeting] = useState<Meeting | null>(null);
  const [editScope, setEditScope] = useState<MeetingScopeChoice>('single');
  const [formTitle, setFormTitle] = useState('');
  const [formDate, setFormDate] = useState(() => addDaysYMD(getTodayDhakaYMD(), 1));
  const [formTime, setFormTime] = useState('21:00');
  const [formDuration, setFormDuration] = useState<number>(60);
  const [formType, setFormType] = useState<MeetingType>('online');
  const [formLink, setFormLink] = useState('');
  const [formPlace, setFormPlace] = useState('');
  const [formMapLink, setFormMapLink] = useState('');
  const [formAgendaTexts, setFormAgendaTexts] = useState<string[]>(['']);
  const [formInviteeMode, setFormInviteeMode] = useState<'all' | 'selected'>('all');
  const [formSelectedIds, setFormSelectedIds] = useState<string[]>([]);
  const [formLinkedPollId, setFormLinkedPollId] = useState<string>('');
  const [formIsElectionTemplate, setFormIsElectionTemplate] = useState(false);
  const [formRecurrence, setFormRecurrence] = useState<MeetingRecurrence>('none');
  const [formShareToChat, setFormShareToChat] = useState(true);
  const [showMeetGuide, setShowMeetGuide] = useState(false);
  const [savingSchedule, setSavingSchedule] = useState(false);

  // Cancel modal
  const [cancelTarget, setCancelTarget] = useState<Meeting | null>(null);
  const [cancelReason, setCancelReason] = useState('');
  const [cancelScope, setCancelScope] = useState<MeetingScopeChoice>('single');
  const [cancelling, setCancelling] = useState(false);

  // Minutes modal
  const [minutesTarget, setMinutesTarget] = useState<Meeting | null>(null);
  const [decisionsDraft, setDecisionsDraft] = useState<string[]>(['']);
  const [actionsDraft, setActionsDraft] = useState<MeetingActionItem[]>([]);
  const [savingMinutes, setSavingMinutes] = useState(false);

  const deepLinkedMeetingId = searchParams.get('meeting');
  const scrolledRef = useRef<string | null>(null);

  useEffect(() => {
    const timer = window.setInterval(() => setNowMs(Date.now()), 30_000);
    return () => window.clearInterval(timer);
  }, []);

  const isActiveManager = Boolean(
    selectedMess &&
      selectedMess.myRole === 'manager' &&
      selectedMess.myStatus === 'active'
  );
  const isLeft = selectedMess?.myStatus === 'left';
  const myMember = useMemo(
    () => (user ? members.find((m) => m.uid === user.uid) ?? null : null),
    [members, user]
  );
  const isOfflineMemberAccount = Boolean(
    myMember && (myMember.isOffline || !myMember.uid)
  );
  const activeAppMembers = useMemo(
    () => getActiveAppMembers(members),
    [members]
  );

  useEffect(() => {
    if (!selectedMess || !user || isLeft) {
      setMeetings([]);
      setMeetingsReady(true);
      return;
    }
    setMeetingsReady(false);
    const unsub = subscribeMessMeetings(
      selectedMess.id,
      user.uid,
      isActiveManager,
      (list) => {
        setMeetings(list);
        setMeetingsReady(true);
      },
      () => setMeetingsReady(true)
    );
    return unsub;
  }, [selectedMess?.id, user?.uid, isActiveManager, isLeft]);

  useEffect(() => {
    if (!selectedMess || isLeft) {
      setPolls([]);
      return;
    }
    const unsub = subscribeMessPolls({
      messId: selectedMess.id,
      onData: (list) => setPolls(list),
      onError: () => setPolls([]),
    });
    return unsub;
  }, [selectedMess?.id, isLeft]);

  // Automatic idempotent 1-day and 1-hour reminders for invited/visible scheduled meetings
  useEffect(() => {
    if (!selectedMess || !user || !meetingsReady || meetings.length === 0) return;
    void ensureAutoMeetingReminders({
      mess: selectedMess,
      members,
      meetings,
      actorUid: user.uid,
    });
  }, [selectedMess, user, members, meetings, meetingsReady]);

  const visibleMeetings = useMemo(
    () =>
      meetings.filter((m) =>
        canViewMeeting(m, user?.uid, isActiveManager)
      ),
    [meetings, user?.uid, isActiveManager]
  );

  const upcomingMeetings = useMemo(
    () =>
      visibleMeetings
        .filter((m) => getMeetingEffectiveStatus(m, nowMs) === 'scheduled')
        .sort((a, b) => a.startsAtMs - b.startsAtMs),
    [visibleMeetings, nowMs]
  );

  const historyMeetings = useMemo(
    () =>
      visibleMeetings
        .filter((m) => {
          const st = getMeetingEffectiveStatus(m, nowMs);
          if (st !== 'done' && st !== 'cancelled') return false;
          return matchesMeetingSearch(m, searchQuery, lang);
        })
        .sort((a, b) => b.startsAtMs - a.startsAtMs),
    [visibleMeetings, nowMs, searchQuery, lang]
  );

  // Switch to History automatically & scroll if deep-linked meeting is past/cancelled
  useEffect(() => {
    if (!deepLinkedMeetingId || !meetingsReady) return;
    if (scrolledRef.current === deepLinkedMeetingId) return;
    const match = visibleMeetings.find((m) => m.id === deepLinkedMeetingId);
    if (!match) return;
    const st = getMeetingEffectiveStatus(match, nowMs);
    if (st !== 'scheduled') {
      setTab('history');
    } else {
      setTab('upcoming');
    }
    scrolledRef.current = deepLinkedMeetingId;
    window.setTimeout(() => {
      document
        .getElementById(`meeting-${deepLinkedMeetingId}`)
        ?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }, 120);
  }, [deepLinkedMeetingId, meetingsReady, visibleMeetings, nowMs]);

  if (!authReady) {
    return (
      <div className="min-h-screen bg-[#F7F8F5] flex items-center justify-center">
        <Loader2 className="w-7 h-7 animate-spin text-[#0B5D3B]" />
      </div>
    );
  }
  if (!user) return <Navigate to="/login" state={{ from: location }} replace />;

  const handleBack = () => {
    const state = location.state as { backTo?: string } | null;
    if (state?.backTo) {
      navigate(state.backTo);
      return;
    }
    navigate(selectedMess ? `/app/more?mess=${selectedMess.id}` : '/app/more');
  };

  const openCreateModal = () => {
    setEditingMeeting(null);
    setEditScope('single');
    setFormTitle('');
    setFormDate(addDaysYMD(getTodayDhakaYMD(), 1));
    setFormTime('21:00');
    setFormDuration(60);
    setFormType('online');
    setFormLink('');
    setFormPlace('');
    setFormMapLink('');
    setFormAgendaTexts(['']);
    setFormInviteeMode('all');
    setFormSelectedIds(activeAppMembers.map((m) => m.uid as string));
    setFormLinkedPollId('');
    setFormIsElectionTemplate(false);
    setFormRecurrence('none');
    setFormShareToChat(true);
    setShowMeetGuide(false);
    setScheduleOpen(true);
  };

  const openEditModal = (m: Meeting) => {
    setEditingMeeting(m);
    setEditScope('single');
    setFormTitle(m.title);
    setFormDate(m.date);
    setFormTime(m.timeHHMM);
    setFormDuration(m.durationMinutes);
    setFormType(m.type);
    setFormLink(m.meetingLink ?? '');
    setFormPlace(m.place ?? '');
    setFormMapLink(m.mapLink ?? '');
    setFormAgendaTexts(
      m.agenda.length > 0 ? m.agenda.map((a) => a.text) : ['']
    );
    setFormInviteeMode(m.inviteeMode);
    setFormSelectedIds(
      m.inviteeMode === 'selected'
        ? m.inviteeIds
        : activeAppMembers.map((mem) => mem.uid as string)
    );
    setFormLinkedPollId(m.linkedPollId ?? '');
    setFormIsElectionTemplate(m.isElectionTemplate);
    setFormRecurrence(m.recurrence);
    setFormShareToChat(false);
    setShowMeetGuide(false);
    setScheduleOpen(true);
  };

  const applyElectionTemplate = () => {
    setFormIsElectionTemplate(true);
    if (!formTitle.trim()) {
      setFormTitle(
        bi(
          'মাস শেষের হিসাব ও ম্যানেজার নির্বাচন মিটিং',
          'Monthly Hisab & Manager Election Meeting'
        )
      );
    }
    const preset =
      lang === 'en'
        ? [...ELECTION_MEETING_TEMPLATE_AGENDA_EN]
        : [...ELECTION_MEETING_TEMPLATE_AGENDA_BN];
    setFormAgendaTexts(preset);
    const activeElectionPoll = polls.find(
      (p) => p.type === 'election' && p.status !== 'cancelled'
    );
    if (activeElectionPoll && !formLinkedPollId) {
      setFormLinkedPollId(activeElectionPoll.id);
    }
    showToast(bi('নির্বাচন মিটিং টেমপ্লেট বসানো হয়েছে ✓', 'Election meeting template applied ✓'));
  };

  const linkPreview =
    formType === 'online' && formLink.trim()
      ? validateMeetingLink(formLink)
      : null;

  const mapPreview =
    formType === 'in_person' && formMapLink.trim()
      ? validateOptionalMapLink(formMapLink)
      : null;

  const handleSaveSchedule = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedMess || !user || savingSchedule || !isOnline) {
      if (!isOnline) showToast(bi('অফলাইনে মিটিং সেভ করা যাবে না।', 'Cannot save meeting offline.'));
      return;
    }
    if (!formTitle.trim()) {
      showToast(bi('মিটিংয়ের শিরোনাম দিন।', 'Enter a meeting title.'));
      return;
    }
    if (!isValidYMD(formDate) || !isValidHHMM(formTime)) {
      showToast(bi('সঠিক তারিখ ও সময় দিন।', 'Enter valid date and time.'));
      return;
    }
    if (formType === 'online') {
      const check = validateMeetingLink(formLink);
      if (!check.ok) {
        showToast(lang === 'en' ? check.errorEn || 'Invalid link' : check.errorBn || 'ভুল লিংক');
        return;
      }
    } else {
      if (!formPlace.trim()) {
        showToast(bi('মিটিংয়ের স্থান লিখুন।', 'Enter meeting place.'));
        return;
      }
      const mCheck = validateOptionalMapLink(formMapLink);
      if (!mCheck.ok) {
        showToast(lang === 'en' ? mCheck.errorEn || 'Invalid map URL' : mCheck.errorBn || 'ভুল ম্যাপ লিংক');
        return;
      }
    }

    setSavingSchedule(true);
    try {
      const actorName = profile?.name?.trim() || myMember?.name || 'ম্যানেজার';
      if (editingMeeting) {
        const count = await updateMeetingSchedule({
          mess: selectedMess,
          members,
          meeting: editingMeeting,
          allMeetings: meetings,
          scope: editScope,
          actorUid: user.uid,
          actorName,
          title: formTitle,
          date: formDate,
          timeHHMM: formTime,
          durationMinutes: formDuration,
          type: formType,
          meetingLink: formLink,
          place: formPlace,
          mapLink: formMapLink,
          agendaTexts: formAgendaTexts,
          inviteeMode: formInviteeMode,
          selectedInviteeIds: formSelectedIds,
          linkedPollId: formLinkedPollId || null,
          isElectionTemplate: formIsElectionTemplate,
        });
        showToast(
          count > 1
            ? bi(`${count}টি মিটিং আপডেট হয়েছে ✓`, `Updated ${count} meetings ✓`)
            : bi('মিটিং আপডেট হয়েছে ✓', 'Meeting updated ✓')
        );
      } else {
        await createMeetingSchedule({
          mess: selectedMess,
          members,
          actorUid: user.uid,
          actorName,
          title: formTitle,
          date: formDate,
          timeHHMM: formTime,
          durationMinutes: formDuration,
          type: formType,
          meetingLink: formLink,
          place: formPlace,
          mapLink: formMapLink,
          agendaTexts: formAgendaTexts,
          inviteeMode: formInviteeMode,
          selectedInviteeIds: formSelectedIds,
          linkedPollId: formLinkedPollId || null,
          isElectionTemplate: formIsElectionTemplate,
          recurrence: formRecurrence,
          shareToChat: formShareToChat,
        });
        showToast(bi('মিটিং ডাকা হয়েছে ✓', 'Meeting scheduled ✓'));
      }
      setScheduleOpen(false);
    } catch (err) {
      showToast(err instanceof Error ? err.message : bi('সেভ করা যায়নি', 'Save failed'));
    } finally {
      setSavingSchedule(false);
    }
  };

  const handleConfirmCancel = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedMess || !user || !cancelTarget || cancelling || !isOnline) return;
    if (cancelReason.trim().length < MEETING_CONSTRAINTS.CANCEL_REASON_MIN) {
      showToast(bi('বাতিলের কারণ কমপক্ষে ৩ অক্ষরে লিখুন।', 'Enter at least 3 characters.'));
      return;
    }
    setCancelling(true);
    try {
      const actorName = profile?.name?.trim() || myMember?.name || 'ম্যানেজার';
      await cancelMeetingWithReason({
        mess: selectedMess,
        members,
        meeting: cancelTarget,
        allMeetings: meetings,
        scope: cancelScope,
        reason: cancelReason,
        actorUid: user.uid,
        actorName,
      });
      setCancelTarget(null);
      setCancelReason('');
      showToast(bi('মিটিং বাতিল হয়েছে', 'Meeting cancelled'));
    } catch (err) {
      showToast(err instanceof Error ? err.message : bi('বাতিল করা যায়নি', 'Failed'));
    } finally {
      setCancelling(false);
    }
  };

  const openMinutesModal = (m: Meeting) => {
    setMinutesTarget(m);
    setDecisionsDraft(
      m.minutes && m.minutes.decisions.length > 0
        ? [...m.minutes.decisions]
        : ['']
    );
    setActionsDraft(
      m.minutes && m.minutes.actions.length > 0 ? [...m.minutes.actions] : []
    );
  };

  const buildLinkedPollSnapshot = (
    m: Meeting
  ): { question: string | null; summary: string | null } => {
    if (!m.linkedPollId) return { question: null, summary: null };
    const p = polls.find((item) => item.id === m.linkedPollId);
    if (!p) {
      return {
        question: m.minutes?.linkedPollQuestion ?? null,
        summary: m.minutes?.linkedPollSummary ?? null,
      };
    }
    const eligibleCount = getActiveAppMembers(members).length;
    const res = computePollResults({ poll: p, eligibleCount });
    const winnerRow = res.winnerOptionId
      ? res.rows.find((r) => r.optionId === res.winnerOptionId) ?? null
      : null;
    if (winnerRow) {
      return {
        question: p.question,
        summary: `${p.question} — ${winnerRow.label} (${res.topCount}/${res.totalBallots} ভোট)`,
      };
    }
    if (res.isTie && res.tiedOptionIds.length > 0) {
      const tiedLabels = res.rows
        .filter((r) => res.tiedOptionIds.includes(r.optionId))
        .map((r) => r.label)
        .join(' / ');
      return {
        question: p.question,
        summary: `${p.question} — সমান ভোট: ${tiedLabels} (${res.topCount}/${res.totalBallots} ভোট)`,
      };
    }
    return {
      question: p.question,
      summary: `${p.question} — মোট ${p.totalVotes} ভোট (${p.status === 'closed' ? 'সমাপ্ত' : 'চলমান'})`,
    };
  };

  const handleSaveMinutes = async (publishNow: boolean) => {
    if (!selectedMess || !user || !minutesTarget || savingMinutes || !isOnline) {
      if (!isOnline) showToast(bi('অফলাইনে সিদ্ধান্ত সেভ করা যায় না।', 'Offline mode cannot save.'));
      return;
    }
    setSavingMinutes(true);
    try {
      const actorName = profile?.name?.trim() || myMember?.name || 'ম্যানেজার';
      const snap = buildLinkedPollSnapshot(minutesTarget);
      await publishOrUpdateMeetingMinutes({
        mess: selectedMess,
        members,
        meeting: minutesTarget,
        decisions: decisionsDraft,
        actions: actionsDraft,
        linkedPollQuestion: snap.question,
        linkedPollSummary: snap.summary,
        actorUid: user.uid,
        actorName,
        publishNow,
      });
      setMinutesTarget(null);
      showToast(
        publishNow && !minutesTarget.minutes?.publishedAt
          ? bi('মিটিংয়ের সিদ্ধান্ত প্রকাশিত হয়েছে ✓', 'Meeting minutes published ✓')
          : bi('মিটিংয়ের সিদ্ধান্ত সংরক্ষিত হয়েছে ✓', 'Minutes saved ✓')
      );
    } catch (err) {
      showToast(err instanceof Error ? err.message : bi('সংরক্ষণ করা যায়নি', 'Save failed'));
    } finally {
      setSavingMinutes(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#F7F8F5] text-[#14201A]">
      {/* Header */}
      <header className="sticky top-[var(--env-bar-height)] lg:top-[calc(var(--env-bar-height)+64px)] z-30 bg-white border-b border-[#E3E9E4] px-4 py-3">
        <div className="max-w-[1280px] mx-auto flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <button
              type="button"
              onClick={handleBack}
              aria-label={t('common.back')}
              className="min-w-[44px] min-h-[44px] rounded-xl hover:bg-[#F7F8F5] flex items-center justify-center text-[#14201A] cursor-pointer shrink-0"
            >
              <ArrowLeft className="w-5 h-5" />
            </button>
            <div className="min-w-0">
              <h1 className="text-base sm:text-lg font-bold text-[#14201A] truncate leading-tight">
                {t('more.meetings')}
              </h1>
              {selectedMess && (
                <p className="text-xs text-[#5B6B62] truncate">
                  {selectedMess.name}
                </p>
              )}
            </div>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <NotificationBell />
            {isActiveManager && selectedMess && !selectedMess.deactivated && (
              <button
                type="button"
                onClick={openCreateModal}
                className="min-h-[44px] px-3.5 rounded-xl bg-[#0B5D3B] hover:bg-[#063D27] text-white text-xs sm:text-sm font-bold inline-flex items-center gap-1.5 cursor-pointer"
              >
                <Plus className="w-4 h-4" />
                <span>{bi('মিটিং ডাকুন', 'Schedule')}</span>
              </button>
            )}
          </div>
        </div>
      </header>

      <OfflineBanner />

      <main className="max-w-[1280px] mx-auto px-4 py-5 pb-24 space-y-4">
        {messesLoading || membersLoading ? (
          <div className="space-y-3">
            {[1, 2].map((i) => (
              <div
                key={i}
                className="rounded-2xl bg-white border border-[#E3E9E4] p-5 space-y-3 animate-pulse"
              >
                <div className="h-4 w-32 rounded bg-[#EAF4EE]" />
                <div className="h-5 w-2/3 rounded bg-[#EAF4EE]" />
                <div className="h-10 w-full rounded-xl bg-[#F7F8F5]" />
              </div>
            ))}
          </div>
        ) : !selectedMess ? (
          <div className="rounded-2xl bg-white border border-[#E3E9E4] shadow-soft p-8 text-center space-y-2">
            <CalendarClock className="w-8 h-8 text-[#0B5D3B] mx-auto" />
            <div className="text-sm font-bold text-[#14201A]">
              {bi('কোনো মেস নির্বাচন করা হয়নি', 'No mess selected')}
            </div>
          </div>
        ) : isLeft ? (
          <div className="rounded-2xl bg-white border border-[#E3E9E4] shadow-soft p-6 text-center space-y-2">
            <Lock className="w-7 h-7 text-[#5B6B62] mx-auto" />
            <div className="text-sm font-bold text-[#14201A]">
              {bi(
                'মেস ছেড়ে যাওয়ায় মিটিংয়ের তথ্য বন্ধ আছে।',
                'Meetings are hidden after leaving the mess.'
              )}
            </div>
          </div>
        ) : (
          <>
            {/* Segmented Tab Switcher */}
            <div className="grid grid-cols-2 gap-2 p-1 rounded-2xl bg-white border border-[#E3E9E4] shadow-soft">
              <button
                type="button"
                onClick={() => setTab('upcoming')}
                className={`min-h-[46px] rounded-xl text-xs sm:text-sm font-bold inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer ${
                  tab === 'upcoming'
                    ? 'bg-[#0B5D3B] text-white'
                    : 'text-[#5B6B62] hover:text-[#14201A]'
                }`}
              >
                <CalendarClock className="w-4 h-4" />
                <span>{bi('আসন্ন', 'Upcoming')}</span>
                {meetingsReady && (
                  <span
                    className={`rounded-full px-2 py-0.5 text-[11px] font-bold tabular-nums ${
                      tab === 'upcoming'
                        ? 'bg-white/20 text-white'
                        : 'bg-[#F7F8F5] text-[#14201A]'
                    }`}
                  >
                    {upcomingMeetings.length}
                  </span>
                )}
              </button>

              <button
                type="button"
                onClick={() => setTab('history')}
                className={`min-h-[46px] rounded-xl text-xs sm:text-sm font-bold inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer ${
                  tab === 'history'
                    ? 'bg-[#0B5D3B] text-white'
                    : 'text-[#5B6B62] hover:text-[#14201A]'
                }`}
              >
                <History className="w-4 h-4" />
                <span>{bi('ইতিহাস', 'History')}</span>
                {meetingsReady && (
                  <span
                    className={`rounded-full px-2 py-0.5 text-[11px] font-bold tabular-nums ${
                      tab === 'history'
                        ? 'bg-white/20 text-white'
                        : 'bg-[#F7F8F5] text-[#14201A]'
                    }`}
                  >
                    {
                      visibleMeetings.filter(
                        (m) => getMeetingEffectiveStatus(m, nowMs) !== 'scheduled'
                      ).length
                    }
                  </span>
                )}
              </button>
            </div>

            {tab === 'history' && (
              <div className="relative">
                <Search className="w-4 h-4 text-[#5B6B62] absolute left-3.5 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder={bi(
                    'শিরোনাম বা তারিখ দিয়ে খুঁজুন (যেমন 2026-12)...',
                    'Search by title or date...'
                  )}
                  className="w-full min-h-[48px] pl-10 pr-4 rounded-xl bg-white border border-[#E3E9E4] text-sm text-[#14201A] focus:outline-none focus:border-[#0B5D3B]"
                />
              </div>
            )}

            {!meetingsReady ? (
              <div className="space-y-3">
                {[1, 2].map((i) => (
                  <div
                    key={i}
                    className="rounded-2xl bg-white border border-[#E3E9E4] p-5 space-y-3 animate-pulse"
                  >
                    <div className="h-4 w-28 rounded bg-[#EAF4EE]" />
                    <div className="h-5 w-3/4 rounded bg-[#EAF4EE]" />
                    <div className="h-12 w-full rounded-xl bg-[#F7F8F5]" />
                  </div>
                ))}
              </div>
            ) : tab === 'upcoming' ? (
              upcomingMeetings.length === 0 ? (
                <div className="rounded-2xl bg-white border border-[#E3E9E4] shadow-soft p-8 text-center space-y-3">
                  <div className="w-12 h-12 rounded-2xl bg-[#EAF4EE] text-[#0B5D3B] flex items-center justify-center mx-auto">
                    <Video className="w-6 h-6" />
                  </div>
                  <div className="text-base font-bold text-[#14201A]">
                    {bi('কোনো আসন্ন মিটিং নেই', 'No upcoming meetings')}
                  </div>
                  <p className="text-xs sm:text-sm text-[#5B6B62] max-w-sm mx-auto leading-relaxed">
                    {isActiveManager
                      ? bi(
                          'হিসাব পর্যালোচনা, বাজার বাজেট বা ম্যানেজার নির্বাচনের জন্য নতুন মিটিং ডাকতে পারেন।',
                          'Schedule a meeting to review monthly Hisab, bazar budget, or manager elections.'
                        )
                      : bi(
                          'আপনাকে কোনো মিটিংয়ে আমন্ত্রণ জানালে তা এখানে দেখাবে।',
                          'Meetings you are invited to will appear here.'
                        )}
                  </p>
                  {isActiveManager && !selectedMess.deactivated && (
                    <button
                      type="button"
                      onClick={openCreateModal}
                      className="min-h-[48px] px-5 rounded-xl bg-[#0B5D3B] hover:bg-[#063D27] text-white text-sm font-bold inline-flex items-center gap-2 cursor-pointer"
                    >
                      <Plus className="w-4 h-4" />
                      <span>{bi('মিটিং ডাকুন', 'Schedule meeting')}</span>
                    </button>
                  )}
                </div>
              ) : (
                <div className="space-y-4">
                  {upcomingMeetings.map((m) => (
                    <MeetingCard
                      key={m.id}
                      meeting={m}
                      mess={selectedMess}
                      members={members}
                      polls={polls}
                      viewerUid={user.uid}
                      viewerName={profile?.name?.trim() || myMember?.name || 'সদস্য'}
                      isActiveManager={isActiveManager}
                      isOfflineMemberAccount={isOfflineMemberAccount}
                      isOnline={isOnline}
                      nowMs={nowMs}
                      highlighted={m.id === deepLinkedMeetingId}
                      onEdit={openEditModal}
                      onCancelOpen={(target) => {
                        setCancelTarget(target);
                        setCancelReason('');
                        setCancelScope('single');
                      }}
                      onMinutesOpen={openMinutesModal}
                      onNavigateChat={() =>
                        navigate(`/app/chat?mess=${encodeURIComponent(selectedMess.id)}`)
                      }
                      onNavigatePoll={(pollId) =>
                        navigate(
                          `/app/polls?mess=${encodeURIComponent(selectedMess.id)}&poll=${encodeURIComponent(pollId)}`
                        )
                      }
                    />
                  ))}
                </div>
              )
            ) : historyMeetings.length === 0 ? (
              <div className="rounded-2xl bg-white border border-[#E3E9E4] shadow-soft p-8 text-center space-y-2">
                <History className="w-7 h-7 text-[#5B6B62] mx-auto" />
                <div className="text-sm font-bold text-[#14201A]">
                  {searchQuery.trim()
                    ? bi('খোঁজা অনুযায়ী কোনো মিটিং পাওয়া যায়নি', 'No matching past meetings')
                    : bi('এখনো কোনো পূর্ববর্তী মিটিং নেই', 'No past or cancelled meetings yet')}
                </div>
              </div>
            ) : (
              <div className="space-y-4">
                {historyMeetings.map((m) => (
                  <MeetingCard
                    key={m.id}
                    meeting={m}
                    mess={selectedMess}
                    members={members}
                    polls={polls}
                    viewerUid={user.uid}
                    viewerName={profile?.name?.trim() || myMember?.name || 'সদস্য'}
                    isActiveManager={isActiveManager}
                    isOfflineMemberAccount={isOfflineMemberAccount}
                    isOnline={isOnline}
                    nowMs={nowMs}
                    highlighted={m.id === deepLinkedMeetingId}
                    onEdit={openEditModal}
                    onCancelOpen={(target) => {
                      setCancelTarget(target);
                      setCancelReason('');
                      setCancelScope('single');
                    }}
                    onMinutesOpen={openMinutesModal}
                    onNavigateChat={() =>
                      navigate(`/app/chat?mess=${encodeURIComponent(selectedMess.id)}`)
                    }
                    onNavigatePoll={(pollId) =>
                      navigate(
                        `/app/polls?mess=${encodeURIComponent(selectedMess.id)}&poll=${encodeURIComponent(pollId)}`
                      )
                    }
                  />
                ))}
              </div>
            )}

            {/* Honest Notification & External Call Note */}
            <div className="rounded-2xl bg-white border border-[#E3E9E4] p-4 flex items-start gap-2.5 text-xs text-[#5B6B62]">
              <AlertCircle className="w-4 h-4 text-[#0B5D3B] shrink-0 mt-0.5" />
              <p className="leading-relaxed">
                {bi(
                  'মিটিং ১ দিন ও ১ ঘণ্টা আগে ইন-অ্যাপ রিমাইন্ডার পাঠানো হয়। ডিভাইসে পুশ নোটিফিকেশন পাঠাতে সার্ভার FCM সেটআপ প্রয়োজন। অনলাইন মিটিং বাইরের Google Meet / Zoom / WhatsApp লিংকে খোলে।',
                  'In-app reminders fire 1 day and 1 hour before meetings; background device push requires server FCM setup. Online meetings open in external apps.'
                )}
              </p>
            </div>
          </>
        )}
      </main>

      {/* Schedule / Edit Meeting Modal */}
      {scheduleOpen && selectedMess && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-[#14201A]/50 backdrop-blur-[2px] p-0 sm:p-4"
          onClick={(e) => {
            if (e.target === e.currentTarget && !savingSchedule) setScheduleOpen(false);
          }}
        >
          <div className="w-full sm:max-w-lg max-h-[92dvh] flex flex-col rounded-t-3xl sm:rounded-2xl bg-white border border-[#E3E9E4] shadow-soft overflow-hidden">
            <div className="px-5 py-4 border-b border-[#E3E9E4] flex items-center justify-between gap-2 shrink-0">
              <h2 className="text-base font-bold text-[#14201A]">
                {editingMeeting
                  ? bi('মিটিং পরিবর্তন করুন', 'Edit meeting')
                  : bi('নতুন মিটিং ডাকুন', 'Schedule meeting')}
              </h2>
              <button
                type="button"
                onClick={() => setScheduleOpen(false)}
                className="w-9 h-9 rounded-xl hover:bg-[#F7F8F5] text-[#5B6B62] flex items-center justify-center cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form
              onSubmit={handleSaveSchedule}
              className="flex-1 overflow-y-auto px-5 py-4 space-y-4"
            >
              {/* Edit Series Scope Selector */}
              {editingMeeting?.seriesId && (
                <div className="rounded-xl bg-[#FFF7ED] border border-[#F97316]/35 p-3 space-y-2">
                  <div className="text-xs font-bold text-[#C2410C]">
                    {bi(
                      'এটি একটি ধারাবাহিক সিরিজের অংশ — কোনগুলো বদলাবেন?',
                      'Part of a recurring series — apply changes to:'
                    )}
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() => setEditScope('single')}
                      className={`min-h-[42px] rounded-xl text-xs font-bold border cursor-pointer ${
                        editScope === 'single'
                          ? 'bg-[#0B5D3B] text-white border-[#0B5D3B]'
                          : 'bg-white text-[#14201A] border-[#E3E9E4]'
                      }`}
                    >
                      {bi('শুধু এই মিটিং', 'This meeting only')}
                    </button>
                    <button
                      type="button"
                      onClick={() => setEditScope('series')}
                      className={`min-h-[42px] rounded-xl text-xs font-bold border cursor-pointer ${
                        editScope === 'series'
                          ? 'bg-[#0B5D3B] text-white border-[#0B5D3B]'
                          : 'bg-white text-[#14201A] border-[#E3E9E4]'
                      }`}
                    >
                      {bi('পুরো সিরিজ (সামনের সব)', 'Entire upcoming series')}
                    </button>
                  </div>
                </div>
              )}

              {/* One-tap Election Meeting Template */}
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-[#EAF4EE]/65 border border-[#0B5D3B]/20 px-3.5 py-2.5">
                <div className="text-xs font-bold text-[#0B5D3B]">
                  {bi('দ্রুত টেমপ্লেট: নির্বাচন ও হিসাব মিটিং', 'Quick preset: Election meeting')}
                </div>
                <button
                  type="button"
                  onClick={applyElectionTemplate}
                  className="min-h-[36px] px-3 rounded-lg bg-[#0B5D3B] hover:bg-[#063D27] text-white text-xs font-bold cursor-pointer"
                >
                  {bi('ব্যবহার করুন', 'Apply template')}
                </button>
              </div>

              <div>
                <label className="block text-xs font-bold text-[#5B6B62] mb-1">
                  {bi('শিরোনাম *', 'Title *')}
                </label>
                <input
                  type="text"
                  required
                  maxLength={MEETING_CONSTRAINTS.TITLE_MAX}
                  value={formTitle}
                  onChange={(e) => setFormTitle(e.target.value)}
                  placeholder={bi(
                    'যেমন: ডিসেম্বর মাসের হিসাব পর্যালোচনা',
                    'e.g. Monthly Hisab Review'
                  )}
                  className="w-full min-h-[48px] rounded-xl border border-[#E3E9E4] bg-[#F7F8F5] px-3.5 text-sm text-[#14201A] focus:outline-none focus:border-[#0B5D3B]"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold text-[#5B6B62] mb-1">
                    {bi('তারিখ *', 'Date *')}
                  </label>
                  <input
                    type="date"
                    required
                    value={formDate}
                    onChange={(e) => setFormDate(e.target.value)}
                    className="w-full min-h-[48px] rounded-xl border border-[#E3E9E4] bg-[#F7F8F5] px-3 text-sm text-[#14201A] focus:outline-none focus:border-[#0B5D3B]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-[#5B6B62] mb-1">
                    {bi('সময় (ঢাকা) *', 'Time (Dhaka) *')}
                  </label>
                  <input
                    type="time"
                    required
                    value={formTime}
                    onChange={(e) => setFormTime(e.target.value)}
                    className="w-full min-h-[48px] rounded-xl border border-[#E3E9E4] bg-[#F7F8F5] px-3 text-sm text-[#14201A] focus:outline-none focus:border-[#0B5D3B]"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-bold text-[#5B6B62] mb-1">
                  {bi('আনুমানিক সময়কাল', 'Estimated duration')}
                </label>
                <div className="flex flex-wrap gap-2">
                  {[30, 45, 60, 90, 120].map((mins) => (
                    <button
                      key={mins}
                      type="button"
                      onClick={() => setFormDuration(mins)}
                      className={`min-h-[40px] px-3 rounded-xl text-xs font-bold border cursor-pointer tabular-nums ${
                        formDuration === mins
                          ? 'bg-[#0B5D3B] text-white border-[#0B5D3B]'
                          : 'bg-white text-[#14201A] border-[#E3E9E4]'
                      }`}
                    >
                      {mins} {bi('মি.', 'min')}
                    </button>
                  ))}
                </div>
              </div>

              {/* Type Selector */}
              <div>
                <label className="block text-xs font-bold text-[#5B6B62] mb-1">
                  {bi('ধরন *', 'Meeting type *')}
                </label>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => setFormType('online')}
                    className={`min-h-[48px] rounded-xl text-xs sm:text-sm font-bold border inline-flex items-center justify-center gap-1.5 cursor-pointer ${
                      formType === 'online'
                        ? 'bg-[#0B5D3B] text-white border-[#0B5D3B]'
                        : 'bg-white text-[#14201A] border-[#E3E9E4]'
                    }`}
                  >
                    <Video className="w-4 h-4" />
                    <span>{bi('অনলাইন (লিংক)', 'Online link')}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setFormType('in_person')}
                    className={`min-h-[48px] rounded-xl text-xs sm:text-sm font-bold border inline-flex items-center justify-center gap-1.5 cursor-pointer ${
                      formType === 'in_person'
                        ? 'bg-[#0B5D3B] text-white border-[#0B5D3B]'
                        : 'bg-white text-[#14201A] border-[#E3E9E4]'
                    }`}
                  >
                    <MapPin className="w-4 h-4" />
                    <span>{bi('সরাসরি (স্থান)', 'In-person')}</span>
                  </button>
                </div>
              </div>

              {formType === 'online' ? (
                <div className="space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <label className="text-xs font-bold text-[#5B6B62]">
                      {bi('মিটিং লিংক (Google Meet / Zoom / WhatsApp) *', 'Meeting URL *')}
                    </label>
                    <button
                      type="button"
                      onClick={() => setShowMeetGuide((p) => !p)}
                      className="text-[11px] font-bold text-[#0B5D3B] inline-flex items-center gap-1 cursor-pointer"
                    >
                      <HelpCircle className="w-3.5 h-3.5" />
                      <span>{bi('কিভাবে Meet link বানাবেন', 'How to create Meet link')}</span>
                    </button>
                  </div>

                  {showMeetGuide && (
                    <div className="rounded-xl bg-[#EAF4EE] border border-[#0B5D3B]/25 p-3 text-xs text-[#14201A] space-y-1">
                      <div className="font-bold text-[#0B5D3B]">
                        {bi('Google Meet লিংক বানানোর সহজ নিয়ম:', 'Quick Google Meet link steps:')}
                      </div>
                      <p>
                        {bi(
                          '১) meet.google.com খুলুন → ২) "New meeting" ট্যাপ করুন → ৩) "Create a meeting for later" বাছুন → ৪) পাওয়া https://meet.google.com/... লিংকটি কপি করে নিচে দিন। (অ্যাপের ভেতর কল নয়, লিংকে ক্লিক করলে Meet/Zoom/WhatsApp খুলবে।)',
                          '1) Open meet.google.com → 2) Tap "New meeting" → 3) Pick "Create a meeting for later" → 4) Copy & paste the https:// link below.'
                        )}
                      </p>
                    </div>
                  )}

                  <input
                    type="url"
                    required
                    value={formLink}
                    onChange={(e) => setFormLink(e.target.value)}
                    placeholder="https://meet.google.com/xxx-xxxx-xxx"
                    className="w-full min-h-[48px] rounded-xl border border-[#E3E9E4] bg-[#F7F8F5] px-3.5 text-sm text-[#14201A] focus:outline-none focus:border-[#0B5D3B]"
                  />

                  {linkPreview && (
                    <div
                      className={`text-xs font-bold flex items-center gap-1.5 ${
                        linkPreview.ok ? 'text-[#0B5D3B]' : 'text-[#B91C1C]'
                      }`}
                    >
                      {linkPreview.ok ? (
                        <>
                          <CheckCircle2 className="w-3.5 h-3.5" />
                          <span>
                            {bi('শনাক্ত হয়েছে: ', 'Detected: ')}
                            {getProviderLabel(linkPreview.provider, lang)}
                          </span>
                        </>
                      ) : (
                        <>
                          <AlertTriangle className="w-3.5 h-3.5" />
                          <span>
                            {lang === 'en' ? linkPreview.errorEn : linkPreview.errorBn}
                          </span>
                        </>
                      )}
                    </div>
                  )}
                </div>
              ) : (
                <div className="space-y-3">
                  <div>
                    <label className="block text-xs font-bold text-[#5B6B62] mb-1">
                      {bi('স্থান / রুম *', 'Place / Room *')}
                    </label>
                    <input
                      type="text"
                      required
                      maxLength={MEETING_CONSTRAINTS.PLACE_MAX}
                      value={formPlace}
                      onChange={(e) => setFormPlace(e.target.value)}
                      placeholder={bi(
                        'যেমন: ডাইনিং রুম বা রুম ২০২',
                        'e.g. Dining room or Room 202'
                      )}
                      className="w-full min-h-[48px] rounded-xl border border-[#E3E9E4] bg-[#F7F8F5] px-3.5 text-sm text-[#14201A] focus:outline-none focus:border-[#0B5D3B]"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-bold text-[#5B6B62] mb-1">
                      {bi('ম্যাপ লিংক (ঐচ্ছিক)', 'Map link (optional)')}
                    </label>
                    <input
                      type="url"
                      value={formMapLink}
                      onChange={(e) => setFormMapLink(e.target.value)}
                      placeholder="https://maps.app.goo.gl/..."
                      className="w-full min-h-[48px] rounded-xl border border-[#E3E9E4] bg-[#F7F8F5] px-3.5 text-sm text-[#14201A] focus:outline-none focus:border-[#0B5D3B]"
                    />
                    {mapPreview && !mapPreview.ok && (
                      <p className="mt-1 text-xs font-bold text-[#B91C1C]">
                        {lang === 'en' ? mapPreview.errorEn : mapPreview.errorBn}
                      </p>
                    )}
                  </div>
                </div>
              )}

              {/* Recurring (Create only) */}
              {!editingMeeting && (
                <div>
                  <label className="block text-xs font-bold text-[#5B6B62] mb-1">
                    {bi('পুনরাবৃত্তি (রিকারিং)', 'Repeat schedule')}
                  </label>
                  <div className="grid grid-cols-3 gap-2">
                    {(
                      [
                        { k: 'none', bn: 'একবার', en: 'Once' },
                        { k: 'weekly', bn: 'প্রতি সপ্তাহে', en: 'Weekly (8x)' },
                        { k: 'monthly', bn: 'প্রতি মাসে', en: 'Monthly (6x)' },
                      ] as const
                    ).map((opt) => (
                      <button
                        key={opt.k}
                        type="button"
                        onClick={() => setFormRecurrence(opt.k)}
                        className={`min-h-[44px] rounded-xl text-xs font-bold border cursor-pointer ${
                          formRecurrence === opt.k
                            ? 'bg-[#0B5D3B] text-white border-[#0B5D3B]'
                            : 'bg-white text-[#14201A] border-[#E3E9E4]'
                        }`}
                      >
                        {bi(opt.bn, opt.en)}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {/* Agenda List Builder */}
              <div className="space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <label className="text-xs font-bold text-[#5B6B62]">
                    {bi('এজেন্ডা (আলোচ্য বিষয়)', 'Agenda points')}
                  </label>
                  {formAgendaTexts.length < MEETING_CONSTRAINTS.AGENDA_MAX_ITEMS && (
                    <button
                      type="button"
                      onClick={() => setFormAgendaTexts((prev) => [...prev, ''])}
                      className="text-xs font-bold text-[#0B5D3B] inline-flex items-center gap-1 cursor-pointer"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      <span>{bi('আরও যোগ', 'Add item')}</span>
                    </button>
                  )}
                </div>
                <div className="space-y-2">
                  {formAgendaTexts.map((val, idx) => (
                    <div key={idx} className="flex items-center gap-2">
                      <span className="w-6 text-xs font-bold text-[#5B6B62] text-center tabular-nums">
                        {idx + 1}.
                      </span>
                      <input
                        type="text"
                        maxLength={MEETING_CONSTRAINTS.AGENDA_ITEM_MAX}
                        value={val}
                        onChange={(e) => {
                          const next = [...formAgendaTexts];
                          next[idx] = e.target.value;
                          setFormAgendaTexts(next);
                        }}
                        placeholder={bi('আলোচনার বিষয়...', 'Agenda item...')}
                        className="flex-1 min-h-[44px] rounded-xl border border-[#E3E9E4] bg-[#F7F8F5] px-3 text-sm text-[#14201A] focus:outline-none focus:border-[#0B5D3B]"
                      />
                      {formAgendaTexts.length > 1 && (
                        <button
                          type="button"
                          onClick={() =>
                            setFormAgendaTexts((prev) =>
                              prev.filter((_, i) => i !== idx)
                            )
                          }
                          aria-label={bi('মুছুন', 'Delete')}
                          className="w-9 h-9 rounded-xl text-[#B91C1C] hover:bg-[#FEF2F2] flex items-center justify-center cursor-pointer"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      )}
                    </div>
                  ))}
                </div>
              </div>

              {/* Linked Poll Selector */}
              <div>
                <div className="flex items-center justify-between gap-2 mb-1">
                  <label className="text-xs font-bold text-[#5B6B62]">
                    {bi('সংযুক্ত ভোট (ঐচ্ছিক)', 'Link a poll (optional)')}
                  </label>
                  <button
                    type="button"
                    onClick={() => {
                      setScheduleOpen(false);
                      navigate(
                        `/app/polls?mess=${encodeURIComponent(selectedMess.id)}&tab=election`
                      );
                    }}
                    className="text-[11px] font-bold text-[#F97316] hover:underline cursor-pointer"
                  >
                    {bi('নতুন ভোট খুলতে যান →', 'Create poll →')}
                  </button>
                </div>
                <select
                  value={formLinkedPollId}
                  onChange={(e) => setFormLinkedPollId(e.target.value)}
                  className="w-full min-h-[48px] rounded-xl border border-[#E3E9E4] bg-[#F7F8F5] px-3 text-sm text-[#14201A] focus:outline-none focus:border-[#0B5D3B]"
                >
                  <option value="">
                    {bi('কোনো ভোট সংযুক্ত নেই', 'No linked poll')}
                  </option>
                  {polls
                    .filter((p) => p.status !== 'cancelled')
                    .map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.type === 'election' ? '[নির্বাচন] ' : ''}
                        {p.question.slice(0, 70)}
                      </option>
                    ))}
                </select>
              </div>

              {/* Invitees Selector */}
              <div className="space-y-2">
                <label className="block text-xs font-bold text-[#5B6B62]">
                  {bi('আমন্ত্রিত সদস্য', 'Invitees')}
                </label>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => setFormInviteeMode('all')}
                    className={`min-h-[44px] rounded-xl text-xs font-bold border inline-flex items-center justify-center gap-1.5 cursor-pointer ${
                      formInviteeMode === 'all'
                        ? 'bg-[#0B5D3B] text-white border-[#0B5D3B]'
                        : 'bg-white text-[#14201A] border-[#E3E9E4]'
                    }`}
                  >
                    <Users className="w-4 h-4" />
                    <span>{bi('সব সক্রিয় সদস্য', 'All active members')}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setFormInviteeMode('selected')}
                    className={`min-h-[44px] rounded-xl text-xs font-bold border inline-flex items-center justify-center gap-1.5 cursor-pointer ${
                      formInviteeMode === 'selected'
                        ? 'bg-[#0B5D3B] text-white border-[#0B5D3B]'
                        : 'bg-white text-[#14201A] border-[#E3E9E4]'
                    }`}
                  >
                    <Lock className="w-4 h-4" />
                    <span>{bi('নির্বাচিত সদস্য', 'Selected members')}</span>
                  </button>
                </div>

                {formInviteeMode === 'selected' && (
                  <div className="rounded-xl bg-[#F7F8F5] border border-[#E3E9E4] p-3 space-y-1.5 max-h-44 overflow-y-auto">
                    {activeAppMembers.map((mem) => {
                      const uid = mem.uid as string;
                      const isSelf = uid === user.uid;
                      const checked = isSelf || formSelectedIds.includes(uid);
                      return (
                        <label
                          key={uid}
                          className="flex items-center justify-between gap-2 py-1 text-xs font-semibold text-[#14201A] cursor-pointer"
                        >
                          <span className="truncate">
                            {mem.name}
                            {isSelf ? bi(' (আপনি)', ' (You)') : ''}
                          </span>
                          <input
                            type="checkbox"
                            disabled={isSelf}
                            checked={checked}
                            onChange={(e) => {
                              if (e.target.checked) {
                                setFormSelectedIds((prev) =>
                                  Array.from(new Set([...prev, uid]))
                                );
                              } else {
                                setFormSelectedIds((prev) =>
                                  prev.filter((id) => id !== uid)
                                );
                              }
                            }}
                            className="w-4 h-4 accent-[#0B5D3B]"
                          />
                        </label>
                      );
                    })}
                    <p className="text-[11px] text-[#5B6B62] pt-1">
                      {bi(
                        'কেবল নির্বাচিত সদস্য ও ম্যানেজার এই মিটিং, লিংক ও সিদ্ধান্ত দেখতে পাবেন।',
                        'Only selected invitees and the manager can view this meeting.'
                      )}
                    </p>
                  </div>
                )}
              </div>

              {!editingMeeting && formInviteeMode === 'all' && (
                <label className="flex items-center gap-2.5 text-xs font-bold text-[#14201A] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={formShareToChat}
                    onChange={(e) => setFormShareToChat(e.target.checked)}
                    className="w-4 h-4 accent-[#0B5D3B]"
                  />
                  <span>
                    {bi(
                      'মেস চ্যাটে মিটিংয়ের ঘোষণা পাঠান',
                      'Post announcement in Mess Chat'
                    )}
                  </span>
                </label>
              )}

              <div className="pt-2 flex gap-2">
                <button
                  type="button"
                  disabled={savingSchedule}
                  onClick={() => setScheduleOpen(false)}
                  className="flex-1 min-h-[48px] rounded-xl border border-[#E3E9E4] bg-white text-sm font-bold text-[#5B6B62] cursor-pointer"
                >
                  {t('common.cancel')}
                </button>
                <button
                  type="submit"
                  disabled={savingSchedule}
                  className="flex-1 min-h-[48px] rounded-xl bg-[#0B5D3B] hover:bg-[#063D27] text-white text-sm font-bold inline-flex items-center justify-center gap-2 cursor-pointer disabled:opacity-60"
                >
                  {savingSchedule && <Loader2 className="w-4 h-4 animate-spin" />}
                  <span>
                    {editingMeeting
                      ? bi('আপডেট করুন', 'Save changes')
                      : bi('মিটিং ডাকুন', 'Schedule')}
                  </span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Cancel Meeting Modal */}
      {cancelTarget && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-[#14201A]/50 backdrop-blur-[2px] p-0 sm:p-4"
          onClick={(e) => {
            if (e.target === e.currentTarget && !cancelling) setCancelTarget(null);
          }}
        >
          <div className="w-full sm:max-w-md rounded-t-3xl sm:rounded-2xl bg-white border border-[#E3E9E4] shadow-soft overflow-hidden">
            <div className="px-5 py-4 border-b border-[#E3E9E4] flex items-center justify-between">
              <h2 className="text-base font-bold text-[#B91C1C]">
                {bi('মিটিং বাতিল করুন', 'Cancel meeting')}
              </h2>
              <button
                type="button"
                onClick={() => setCancelTarget(null)}
                className="w-9 h-9 rounded-xl hover:bg-[#F7F8F5] text-[#5B6B62] flex items-center justify-center cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <form onSubmit={handleConfirmCancel} className="p-5 space-y-4">
              <p className="text-xs sm:text-sm font-bold text-[#14201A]">
                {cancelTarget.title}
              </p>

              {cancelTarget.seriesId && (
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => setCancelScope('single')}
                    className={`min-h-[42px] rounded-xl text-xs font-bold border cursor-pointer ${
                      cancelScope === 'single'
                        ? 'bg-[#B91C1C] text-white border-[#B91C1C]'
                        : 'bg-white text-[#14201A] border-[#E3E9E4]'
                    }`}
                  >
                    {bi('শুধু এই মিটিং', 'This meeting only')}
                  </button>
                  <button
                    type="button"
                    onClick={() => setCancelScope('series')}
                    className={`min-h-[42px] rounded-xl text-xs font-bold border cursor-pointer ${
                      cancelScope === 'series'
                        ? 'bg-[#B91C1C] text-white border-[#B91C1C]'
                        : 'bg-white text-[#14201A] border-[#E3E9E4]'
                    }`}
                  >
                    {bi('পুরো সিরিজ (সামনের সব)', 'Entire upcoming series')}
                  </button>
                </div>
              )}

              <div>
                <label className="block text-xs font-bold text-[#5B6B62] mb-1">
                  {bi('বাতিলের কারণ *', 'Cancellation reason *')}
                </label>
                <textarea
                  rows={3}
                  required
                  maxLength={MEETING_CONSTRAINTS.CANCEL_REASON_MAX}
                  value={cancelReason}
                  onChange={(e) => setCancelReason(e.target.value)}
                  placeholder={bi(
                    'যেমন: অনেকেই বাসায় যাওয়ায় মিটিং পিছানো হলো...',
                    'Reason for cancelling...'
                  )}
                  className="w-full rounded-xl border border-[#E3E9E4] bg-[#F7F8F5] p-3 text-sm text-[#14201A] focus:outline-none focus:border-[#B91C1C]"
                />
              </div>

              <div className="flex gap-2">
                <button
                  type="button"
                  disabled={cancelling}
                  onClick={() => setCancelTarget(null)}
                  className="flex-1 min-h-[48px] rounded-xl border border-[#E3E9E4] text-sm font-bold text-[#5B6B62] cursor-pointer"
                >
                  {t('common.back')}
                </button>
                <button
                  type="submit"
                  disabled={cancelling}
                  className="flex-1 min-h-[48px] rounded-xl bg-[#B91C1C] hover:bg-[#991B1B] text-white text-sm font-bold inline-flex items-center justify-center gap-2 cursor-pointer disabled:opacity-60"
                >
                  {cancelling && <Loader2 className="w-4 h-4 animate-spin" />}
                  <span>{bi('বাতিল নিশ্চিত করুন', 'Confirm cancel')}</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Minutes Editor Modal */}
      {minutesTarget && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-[#14201A]/50 backdrop-blur-[2px] p-0 sm:p-4"
          onClick={(e) => {
            if (e.target === e.currentTarget && !savingMinutes) setMinutesTarget(null);
          }}
        >
          <div className="w-full sm:max-w-lg max-h-[92dvh] flex flex-col rounded-t-3xl sm:rounded-2xl bg-white border border-[#E3E9E4] shadow-soft overflow-hidden">
            <div className="px-5 py-4 border-b border-[#E3E9E4] flex items-center justify-between gap-2 shrink-0">
              <div className="min-w-0">
                <h2 className="text-base font-bold text-[#14201A] truncate">
                  {bi('মিটিংয়ের সিদ্ধান্ত (Minutes)', 'Meeting minutes')}
                </h2>
                <p className="text-xs text-[#5B6B62] truncate">
                  {minutesTarget.title}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setMinutesTarget(null)}
                className="w-9 h-9 rounded-xl hover:bg-[#F7F8F5] text-[#5B6B62] flex items-center justify-center cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto px-5 py-4 space-y-4">
              {/* Decisions */}
              <div className="space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <label className="text-xs font-bold text-[#5B6B62]">
                    {bi('গৃহীত সিদ্ধান্তসমূহ', 'Decisions made')}
                  </label>
                  {decisionsDraft.length < MEETING_CONSTRAINTS.DECISIONS_MAX_ITEMS && (
                    <button
                      type="button"
                      onClick={() => setDecisionsDraft((prev) => [...prev, ''])}
                      className="text-xs font-bold text-[#0B5D3B] inline-flex items-center gap-1 cursor-pointer"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      <span>{bi('সিদ্ধান্ত যোগ', 'Add decision')}</span>
                    </button>
                  )}
                </div>

                {decisionsDraft.map((val, idx) => (
                  <div key={idx} className="flex items-center gap-2">
                    <span className="w-6 text-xs font-bold text-[#5B6B62] text-center tabular-nums">
                      {idx + 1}.
                    </span>
                    <input
                      type="text"
                      maxLength={MEETING_CONSTRAINTS.DECISION_MAX}
                      value={val}
                      onChange={(e) => {
                        const next = [...decisionsDraft];
                        next[idx] = e.target.value;
                        setDecisionsDraft(next);
                      }}
                      placeholder={bi('যেমন: বাজার খরচ সপ্তাহে ২ বার হিসাব হবে', 'Decision...')}
                      className="flex-1 min-h-[44px] rounded-xl border border-[#E3E9E4] bg-[#F7F8F5] px-3 text-sm text-[#14201A] focus:outline-none focus:border-[#0B5D3B]"
                    />
                    {decisionsDraft.length > 1 && (
                      <button
                        type="button"
                        onClick={() =>
                          setDecisionsDraft((prev) => prev.filter((_, i) => i !== idx))
                        }
                        className="w-9 h-9 rounded-xl text-[#B91C1C] hover:bg-[#FEF2F2] flex items-center justify-center cursor-pointer"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    )}
                  </div>
                ))}
              </div>

              {/* Action Items */}
              <div className="space-y-2 pt-2 border-t border-[#E3E9E4]">
                <div className="flex items-center justify-between gap-2">
                  <label className="text-xs font-bold text-[#5B6B62]">
                    {bi('করণীয় তালিকা (কে / কী / কবে)', 'Action items (Who / What / Due)')}
                  </label>
                  {actionsDraft.length < MEETING_CONSTRAINTS.ACTIONS_MAX_ITEMS && (
                    <button
                      type="button"
                      onClick={() =>
                        setActionsDraft((prev) => [
                          ...prev,
                          {
                            id: `act_${Date.now().toString(36)}_${prev.length}`,
                            assigneeUid: activeAppMembers[0]?.uid ?? null,
                            assigneeName: activeAppMembers[0]?.name ?? 'সদস্য',
                            task: '',
                            dueDate: null,
                          },
                        ])
                      }
                      className="text-xs font-bold text-[#0B5D3B] inline-flex items-center gap-1 cursor-pointer"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      <span>{bi('করণীয় যোগ', 'Add action')}</span>
                    </button>
                  )}
                </div>

                {actionsDraft.map((act, idx) => (
                  <div
                    key={act.id}
                    className="rounded-xl bg-[#F7F8F5] border border-[#E3E9E4] p-3 space-y-2"
                  >
                    <div className="flex items-center gap-2">
                      <select
                        value={act.assigneeUid ?? ''}
                        onChange={(e) => {
                          const mem = members.find(
                            (m) => (m.uid ?? m.id) === e.target.value
                          );
                          const next = [...actionsDraft];
                          next[idx] = {
                            ...act,
                            assigneeUid: mem?.uid ?? null,
                            assigneeName: mem?.name ?? 'সদস্য',
                          };
                          setActionsDraft(next);
                        }}
                        className="flex-1 min-h-[42px] rounded-xl border border-[#E3E9E4] bg-white px-2.5 text-xs font-bold text-[#14201A]"
                      >
                        {members
                          .filter((m) => m.status === 'active')
                          .map((m) => (
                            <option key={m.id} value={m.uid ?? m.id}>
                              {m.name}
                              {m.isOffline ? ` (${bi('অফলাইন', 'Offline')})` : ''}
                            </option>
                          ))}
                      </select>

                      <input
                        type="date"
                        value={act.dueDate ?? ''}
                        onChange={(e) => {
                          const next = [...actionsDraft];
                          next[idx] = {
                            ...act,
                            dueDate: e.target.value || null,
                          };
                          setActionsDraft(next);
                        }}
                        className="min-h-[42px] rounded-xl border border-[#E3E9E4] bg-white px-2 text-xs text-[#14201A]"
                      />

                      <button
                        type="button"
                        onClick={() =>
                          setActionsDraft((prev) => prev.filter((_, i) => i !== idx))
                        }
                        className="w-9 h-9 rounded-xl text-[#B91C1C] hover:bg-[#FEF2F2] flex items-center justify-center cursor-pointer"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                    <input
                      type="text"
                      maxLength={MEETING_CONSTRAINTS.ACTION_TASK_MAX}
                      value={act.task}
                      onChange={(e) => {
                        const next = [...actionsDraft];
                        next[idx] = { ...act, task: e.target.value };
                        setActionsDraft(next);
                      }}
                      placeholder={bi('কী কাজ করতে হবে...', 'Task description...')}
                      className="w-full min-h-[42px] rounded-xl border border-[#E3E9E4] bg-white px-3 text-xs sm:text-sm text-[#14201A]"
                    />
                  </div>
                ))}
              </div>

              {/* Linked Poll Snapshot Preview */}
              {minutesTarget.linkedPollId && (
                <div className="rounded-xl bg-[#FFFBF5] border border-[#F97316]/35 p-3 text-xs text-[#14201A]">
                  <span className="font-bold text-[#C2410C]">
                    {bi('সংযুক্ত ভোটের ফলাফল স্বয়ংক্রিয়ভাবে যুক্ত হবে: ', 'Linked poll snapshot attached: ')}
                  </span>
                  {buildLinkedPollSnapshot(minutesTarget).summary || bi('ভোট সংযুক্ত আছে', 'Poll linked')}
                </div>
              )}

              <p className="text-[11px] text-[#5B6B62] leading-relaxed">
                {minutesTarget.minutes?.publishedAt
                  ? bi(
                      'প্রকাশিত সিদ্ধান্ত এডিট করলে পরিবর্তনের অডিট রেকর্ড সংরক্ষিত থাকবে।',
                      'Editing published minutes records an audit log entry.'
                    )
                  : minutesTarget.inviteeMode === 'all'
                    ? bi(
                        'প্রকাশ করলে নোটিশ বোর্ড ও মেস চ্যাটে পোস্ট হবে এবং সবাই নোটিফিকেশন পাবেন।',
                        'Publishing posts to the Notice board, Mess Chat, and notifies invitees.'
                      )
                    : bi(
                        'এই মিটিংয়ে নির্দিষ্ট সদস্য আমন্ত্রিত ছিলেন — প্রকাশ করলে কেবল আমন্ত্রিত সদস্যরাই দেখবেন ও নোটিফিকেশন পাবেন।',
                        'Invitees-only meeting: publishing notifies only invited members.'
                      )}
              </p>

              <div className="pt-1 flex gap-2">
                {!minutesTarget.minutes?.publishedAt && (
                  <button
                    type="button"
                    disabled={savingMinutes}
                    onClick={() => void handleSaveMinutes(false)}
                    className="flex-1 min-h-[48px] rounded-xl border border-[#E3E9E4] bg-white text-xs sm:text-sm font-bold text-[#14201A] cursor-pointer disabled:opacity-60"
                  >
                    {bi('খসড়া রাখুন', 'Save draft')}
                  </button>
                )}
                <button
                  type="button"
                  disabled={savingMinutes}
                  onClick={() => void handleSaveMinutes(true)}
                  className="flex-1 min-h-[48px] rounded-xl bg-[#0B5D3B] hover:bg-[#063D27] text-white text-xs sm:text-sm font-bold inline-flex items-center justify-center gap-2 cursor-pointer disabled:opacity-60"
                >
                  {savingMinutes && <Loader2 className="w-4 h-4 animate-spin" />}
                  <span>
                    {minutesTarget.minutes?.publishedAt
                      ? bi('আপডেট সংরক্ষণ', 'Save update')
                      : bi('সিদ্ধান্ত প্রকাশ করুন', 'Publish minutes')}
                  </span>
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
