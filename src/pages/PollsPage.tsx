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
  ArrowRightLeft,
  Award,
  BarChart3,
  BellRing,
  Calendar,
  Check,
  CheckCircle2,
  Clock,
  Eye,
  EyeOff,
  History,
  Loader2,
  Lock,
  MessageCircle,
  Pencil,
  Plus,
  Send,
  Settings,
  ShieldCheck,
  Sparkles,
  Trash2,
  UserCheck,
  Users,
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
import { getSafeUiErrorMessage } from '../lib/authErrors';
import { sendPollSystemMessageToChat } from '../lib/chatService';
import {
  addDaysYMD,
  formatDisplayDate,
  formatTimestampDhakaDateTime,
  getDhakaNowHHMM,
  getTodayDhakaYMD,
  isValidHHMM,
  isValidYMD,
} from '../lib/dateUtils';
import {
  updateMessPollSettings,
  type MessMember,
  type MessWithRole,
} from '../lib/messService';
import {
  canCreatePoll,
  canDeletePoll,
  canMemberVote,
  canViewPollResults,
  computePollResults,
  dhakaDateTimeToMs,
  findNextMessMonthStartYMD,
  formatCountdownDhaka,
  formatPollDeadlineDhaka,
  getEligibleVoters,
  getPollEffectiveStatus,
  isManagerInactive30Days,
  msToDhakaDateTimeParts,
  POLL_CONSTRAINTS,
  POLL_TEMPLATES,
  sanitizeOpenVotesForDisplay,
  shouldTrigger3hReminder,
  type HandoverRecord,
  type InactiveElectionRequest,
  type OpenVote,
  type Poll,
  type PollTemplateDefinition,
  type PollTemplateKey,
  type PollType,
  type PollVisibility,
  type RoleHistoryEntry,
  type VoteReceipt,
} from '../lib/pollEngine';
import {
  cancelHandoverOffer,
  cancelPollWithReason,
  castOrChangeVote,
  closePoll,
  createDirectTransferOffer,
  createPoll,
  deletePollBeforeVotes,
  ensureAuto3hPollReminders,
  extendPollDeadline,
  finalizeScheduledHandover,
  getMySecretBallot,
  publishDraftPoll,
  requestInactiveManagerElection,
  respondToElectionWin,
  respondToPendingHandover,
  sendManualPollReminder,
  subscribeActiveHandover,
  subscribeInactiveRequests,
  subscribeMessPolls,
  subscribePollOpenVotes,
  subscribePollVoteReceipts,
  subscribeRoleHistory,
} from '../lib/pollService';
import {
  MEAL_SLOT_LABELS,
  MENU_CONSTRAINTS,
  type MealSlot,
} from '../lib/menuEngine';
import { saveMenuOverride } from '../lib/menuService';

type PollsTab = 'polls' | 'election';

interface PollCardProps {
  poll: Poll;
  mess: MessWithRole;
  members: ReadonlyArray<MessMember>;
  eligibleVoters: ReadonlyArray<MessMember>;
  myMember: MessMember | null;
  myUid: string;
  myName: string;
  isActiveManager: boolean;
  isOnline: boolean;
  nowMs: number;
  highlighted: boolean;
  onExtendClick: (poll: Poll) => void;
  onCancelClick: (poll: Poll) => void;
  onDeleteClick: (poll: Poll) => void;
  onShareToChat: (poll: Poll) => Promise<void>;
  onApplySpecialMealClick?: (poll: Poll, winningDish: string) => void;
}

const PollCard: React.FC<PollCardProps> = ({
  poll,
  mess,
  members,
  eligibleVoters,
  myMember,
  myUid,
  myName,
  isActiveManager,
  isOnline,
  nowMs,
  highlighted,
  onExtendClick,
  onCancelClick,
  onDeleteClick,
  onShareToChat,
  onApplySpecialMealClick,
}) => {
  const { lang, bi, t } = usePreferences();
  const { showToast } = useToast();

  const [receipts, setReceipts] = useState<VoteReceipt[]>([]);
  const [receiptsReady, setReceiptsReady] = useState(false);
  const [openVotes, setOpenVotes] = useState<OpenVote[]>([]);
  const [myBallotIds, setMyBallotIds] = useState<string[]>([]);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [submittingVote, setSubmittingVote] = useState(false);
  const [workingAction, setWorkingAction] = useState<string | null>(null);
  const [showNonVoters, setShowNonVoters] = useState(false);

  const auto3hTriggeredRef = useRef(false);
  const effectiveStatus = getPollEffectiveStatus(poll, nowMs);

  // Subscribe to participation receipts (who voted — NEVER options)
  useEffect(() => {
    setReceiptsReady(false);
    const unsub = subscribePollVoteReceipts({
      messId: mess.id,
      pollId: poll.id,
      onData: (list) => {
        setReceipts(list);
        setReceiptsReady(true);
      },
    });
    return () => unsub();
  }, [mess.id, poll.id]);

  // Subscribe to open votes ONLY when poll.secret === false
  useEffect(() => {
    const unsub = subscribePollOpenVotes({
      messId: mess.id,
      pollId: poll.id,
      isSecret: poll.secret,
      onData: (list) => setOpenVotes(list),
    });
    return () => unsub();
  }, [mess.id, poll.id, poll.secret]);

  const hasVoted = useMemo(
    () => receipts.some((r) => r.uid === myUid),
    [receipts, myUid]
  );

  // Sync own previously cast selection
  useEffect(() => {
    if (!poll.secret) {
      const mine = openVotes.find((v) => v.uid === myUid);
      const ids = mine?.optionIds ?? [];
      setMyBallotIds(ids);
      setSelectedIds((prev) => (prev.length === 0 ? ids : prev));
      return;
    }

    if (!hasVoted) {
      setMyBallotIds([]);
      return;
    }

    let active = true;
    void getMySecretBallot({
      messId: mess.id,
      pollId: poll.id,
      uid: myUid,
    }).then((ballot) => {
      if (!active) return;
      const ids = ballot?.optionIds ?? [];
      setMyBallotIds(ids);
      setSelectedIds((prev) => (prev.length === 0 ? ids : prev));
    });
    return () => {
      active = false;
    };
  }, [mess.id, poll.id, poll.secret, myUid, hasVoted, openVotes]);

  const nonVoters = useMemo(() => {
    const votedUids = new Set(receipts.map((r) => r.uid));
    return eligibleVoters.filter((m) => m.uid && !votedUids.has(m.uid));
  }, [eligibleVoters, receipts]);

  // Trigger deterministic ~3h auto-reminder notification if inside window
  useEffect(() => {
    if (auto3hTriggeredRef.current) return;
    if (!receiptsReady || !isOnline || mess.deactivated) return;
    if (!myMember || myMember.status !== 'active' || myMember.isOffline) return;
    if (!shouldTrigger3hReminder(poll, nowMs)) return;
    const uids = nonVoters.map((m) => m.uid).filter((u): u is string => Boolean(u));
    if (uids.length === 0) return;

    auto3hTriggeredRef.current = true;
    void ensureAuto3hPollReminders({
      messId: mess.id,
      messName: mess.name,
      poll,
      nonVoterUids: uids,
      actorUid: myUid,
    });
  }, [
    receiptsReady,
    isOnline,
    mess.deactivated,
    mess.id,
    mess.name,
    myMember,
    poll,
    nowMs,
    nonVoters,
    myUid,
  ]);

  const votePerm = canMemberVote({
    poll,
    member: myMember,
    hasVoted,
    nowMs,
  });

  const activeMemberCount = useMemo(
    () => members.filter((m) => m.status === 'active').length,
    [members]
  );
  const turnoutDenominator = Math.max(activeMemberCount, eligibleVoters.length);
  const resultsVisible = canViewPollResults({ poll, nowMs });
  const computed = useMemo(
    () =>
      computePollResults({
        poll,
        eligibleCount: turnoutDenominator,
      }),
    [poll, turnoutDenominator]
  );

  const safeOpenVotes = useMemo(
    () => sanitizeOpenVotesForDisplay(poll, openVotes),
    [poll, openVotes]
  );

  const votersByOptionId = useMemo(() => {
    const map = new Map<string, string[]>();
    for (const v of safeOpenVotes) {
      for (const optId of v.optionIds) {
        const list = map.get(optId);
        if (list) list.push(v.voterName);
        else map.set(optId, [v.voterName]);
      }
    }
    return map;
  }, [safeOpenVotes]);

  const handleToggleOption = (optionId: string) => {
    if (!votePerm.allowed || submittingVote) return;
    if (poll.multi) {
      setSelectedIds((prev) =>
        prev.includes(optionId)
          ? prev.filter((id) => id !== optionId)
          : [...prev, optionId]
      );
    } else {
      setSelectedIds([optionId]);
    }
  };

  const handleSubmitVote = async () => {
    if (!votePerm.allowed || submittingVote) return;
    if (!isOnline) {
      showToast(t('common.offlineDisabled'), 'error');
      return;
    }
    if (selectedIds.length === 0) {
      showToast(bi('অন্তত একটি অপশন বাছাই করুন।', 'Select at least one option.'), 'error');
      return;
    }
    setSubmittingVote(true);
    try {
      await castOrChangeVote({
        messId: mess.id,
        poll,
        voterUid: myUid,
        voterName: myName,
        optionIds: selectedIds,
      });
      setMyBallotIds(selectedIds);
      showToast(
        hasVoted
          ? bi('আপনার ভোট আপডেট হয়েছে ✓', 'Vote updated ✓')
          : bi('আপনার ভোট জমা হয়েছে ✓', 'Vote submitted ✓')
      );
    } catch (err) {
      const msg = getSafeUiErrorMessage(
        err,
        bi('ভোট দেওয়া যায়নি। আবার চেষ্টা করুন।', 'Could not submit vote.'),
        lang
      );
      showToast(msg, 'error');
    } finally {
      setSubmittingVote(false);
    }
  };

  const handlePublish = async () => {
    if (!isActiveManager || workingAction) return;
    if (!isOnline) {
      showToast(t('common.offlineDisabled'), 'error');
      return;
    }
    setWorkingAction('publish');
    try {
      await publishDraftPoll({
        messId: mess.id,
        messName: mess.name,
        poll,
        actorUid: myUid,
        actorName: myName,
        members,
      });
      showToast(bi('ভোট প্রকাশ করা হয়েছে ✓', 'Poll published ✓'));
    } catch (err) {
      showToast(
        getSafeUiErrorMessage(
          err,
          bi('ভোট প্রকাশ করা যায়নি।', 'Could not publish poll.'),
          lang
        ),
        'error'
      );
    } finally {
      setWorkingAction(null);
    }
  };

  const handleCloseEarly = async () => {
    if (!isActiveManager || workingAction) return;
    if (!isOnline) {
      showToast(t('common.offlineDisabled'), 'error');
      return;
    }
    setWorkingAction('close');
    try {
      await closePoll({
        messId: mess.id,
        messName: mess.name,
        poll,
        members,
        actorUid: myUid,
        actorName: myName,
        isManager: true,
        isLazyAutoClose: false,
      });
      showToast(bi('ভোট বন্ধ করা হয়েছে ✓', 'Poll closed ✓'));
    } catch (err) {
      showToast(
        getSafeUiErrorMessage(
          err,
          bi('ভোট বন্ধ করা যায়নি।', 'Could not close poll.'),
          lang
        ),
        'error'
      );
    } finally {
      setWorkingAction(null);
    }
  };

  const handleSendReminder = async () => {
    if (!isActiveManager || workingAction) return;
    if (!isOnline) {
      showToast(t('common.offlineDisabled'), 'error');
      return;
    }
    const uids = nonVoters.map((m) => m.uid).filter((u): u is string => Boolean(u));
    if (uids.length === 0) return;

    setWorkingAction('remind');
    try {
      await sendManualPollReminder({
        messId: mess.id,
        messName: mess.name,
        poll,
        nonVoterUids: uids,
        actorUid: myUid,
        actorName: myName,
      });
      showToast(
        bi(
          `${uids.length} জনকে রিমাইন্ডার পাঠানো হয়েছে ✓`,
          `Reminder sent to ${uids.length} members ✓`
        )
      );
    } catch (err) {
      const msg = getSafeUiErrorMessage(
        err,
        bi('রিমাইন্ডার পাঠানো যায়নি।', 'Could not send reminder.'),
        lang
      );
      showToast(msg, 'error');
    } finally {
      setWorkingAction(null);
    }
  };

  const reminderCooldownMinsLeft = useMemo(() => {
    if (!poll.lastReminderAtMs) return 0;
    const elapsedMs = nowMs - poll.lastReminderAtMs;
    const cooldownMs = POLL_CONSTRAINTS.REMINDER_COOLDOWN_MINUTES * 60000;
    if (elapsedMs >= cooldownMs) return 0;
    return Math.ceil((cooldownMs - elapsedMs) / 60000);
  }, [poll.lastReminderAtMs, nowMs]);

  const deletable = canDeletePoll(poll, myUid, isActiveManager);
  const mySelectionChanged =
    selectedIds.length > 0 &&
    (selectedIds.length !== myBallotIds.length ||
      selectedIds.some((id) => !myBallotIds.includes(id)));

  const statusBadge = (() => {
    switch (effectiveStatus) {
      case 'draft':
        return {
          label: bi('খসড়া', 'Draft'),
          cls: 'bg-[#FFFBEB] text-[#B45309] border border-[#D97706]/25',
        };
      case 'open':
        return {
          label: bi('চলছে', 'Open'),
          cls: 'bg-[#EAF4EE] text-[#0B5D3B] border border-[#0B5D3B]/20',
        };
      case 'closed':
        return {
          label: bi('শেষ', 'Closed'),
          cls: 'bg-[#F1F5F2] text-[#14201A] border border-[#E3E9E4]',
        };
      case 'cancelled':
        return {
          label: bi('বাতিল', 'Cancelled'),
          cls: 'bg-[#FEF2F2] text-[#DC2626] border border-[#DC2626]/25',
        };
    }
  })();

  const winnerOption = computed.winnerOptionId
    ? poll.options.find((o) => o.id === computed.winnerOptionId) ?? null
    : null;

  return (
    <article
      id={`poll-card-${poll.id}`}
      className={`rounded-2xl bg-white border shadow-soft p-4 sm:p-5 space-y-4 transition-all ${
        highlighted
          ? 'border-[#F97316] ring-2 ring-[#F97316]/35'
          : 'border-[#E3E9E4]'
      }`}
    >
      {/* Top Badges Row */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-1.5">
          <span
            className={`rounded-full px-2.5 py-0.5 text-[11px] font-bold inline-flex items-center gap-1 ${
              poll.type === 'election'
                ? 'bg-[#FFF7ED] text-[#C2410C] border border-[#F97316]/25'
                : 'bg-[#EAF4EE] text-[#0B5D3B]'
            }`}
          >
            {poll.type === 'election' ? (
              <Award className="w-3 h-3" />
            ) : (
              <Vote className="w-3 h-3" />
            )}
            <span>
              {poll.type === 'election'
                ? bi('ম্যানেজার নির্বাচন', 'Manager election')
                : bi('ভোট', 'Poll')}
            </span>
          </span>

          <span
            className={`rounded-full px-2.5 py-0.5 text-[11px] font-semibold inline-flex items-center gap-1 ${
              poll.secret
                ? 'bg-[#F1F5F2] text-[#14201A] border border-[#E3E9E4]'
                : 'bg-[#F7F8F5] text-[#5B6B62] border border-[#E3E9E4]'
            }`}
          >
            {poll.secret ? (
              <Lock className="w-3 h-3 text-[#0B5D3B]" />
            ) : (
              <Eye className="w-3 h-3 text-[#5B6B62]" />
            )}
            <span>
              {poll.secret
                ? bi('গোপন ভোট', 'Secret ballot')
                : bi('খোলা ভোট', 'Open poll')}
            </span>
          </span>

          {poll.multi && (
            <span className="rounded-full bg-[#F7F8F5] text-[#5B6B62] border border-[#E3E9E4] px-2.5 py-0.5 text-[11px] font-semibold">
              {bi('একাধিক বাছাই', 'Multi-choice')}
            </span>
          )}
        </div>

        <span className={`rounded-full px-2.5 py-0.5 text-[11px] font-bold ${statusBadge.cls}`}>
          {statusBadge.label}
        </span>
      </div>

      {/* Question & Meta */}
      <div className="space-y-1.5">
        <h3 className="text-base sm:text-lg font-bold text-[#14201A] leading-snug break-words">
          {poll.question}
        </h3>
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs font-medium text-[#5B6B62] tabular-nums">
          <span>
            {bi('তৈরি:', 'By:')} {poll.createdByName}
          </span>
          {poll.deadlineAtMs > 0 && (
            <span className="inline-flex items-center gap-1">
              <Clock className="w-3.5 h-3.5 text-[#0B5D3B]" />
              <span>
                {formatPollDeadlineDhaka(poll.deadlineAtMs, lang)}
                {effectiveStatus === 'open' &&
                  ` (${formatCountdownDhaka(poll.deadlineAtMs, nowMs, lang)})`}
              </span>
            </span>
          )}
          {poll.type === 'election' && computed.quorumRequired !== null && (
            <span>
              {bi(
                `ন্যূনতম ভোট: ${computed.quorumRequired} জন`,
                `Quorum: ${computed.quorumRequired}`
              )}
            </span>
          )}
          {poll.type === 'election' && (
            <span>
              {poll.effectiveFrom
                ? bi(
                    `কার্যকর: ${formatDisplayDate(poll.effectiveFrom, 'bn')} থেকে`,
                    `Effective: ${formatDisplayDate(poll.effectiveFrom, 'en')}`
                  )
                : bi('কার্যকর: সাথে সাথে', 'Effective: Immediately')}
            </span>
          )}
        </div>
      </div>

      {/* Secret Ballot Assurance Banner */}
      {poll.secret && effectiveStatus !== 'cancelled' && (
        <div className="rounded-xl bg-[#EAF4EE]/60 border border-[#0B5D3B]/15 px-3 py-2 flex items-center gap-2 text-xs font-medium text-[#063D27]">
          <ShieldCheck className="w-4 h-4 text-[#0B5D3B] shrink-0" />
          <span>
            {bi(
              'গোপন ভোট — কে কাকে দিয়েছেন তা ম্যানেজার বা কেউ দেখতে পারবে না।',
              'Secret ballot — nobody, including the manager, can see how anyone voted.'
            )}
          </span>
        </div>
      )}

      {/* Cancel Reason */}
      {effectiveStatus === 'cancelled' && poll.cancelReason && (
        <div className="rounded-xl bg-[#FEF2F2] border border-[#DC2626]/20 px-3.5 py-2.5 text-xs sm:text-sm font-medium text-[#DC2626]">
          {bi('বাতিলের কারণ:', 'Cancelled reason:')} {poll.cancelReason}
        </div>
      )}

      {/* Options + Live/Final Results Bars */}
      <div className="space-y-2">
        {computed.rows.map((row) => {
          const isPicked = selectedIds.includes(row.optionId);
          const isMySavedChoice = myBallotIds.includes(row.optionId);
          const optionVoters = votersByOptionId.get(row.optionId) ?? [];
          const canSelect = votePerm.allowed && effectiveStatus === 'open';
          const showWinnerHighlight =
            effectiveStatus === 'closed' &&
            ((poll.type === 'election' && row.isWinner) ||
              (poll.type !== 'election' && row.isLeader && !computed.isTie));

          return (
            <div key={row.optionId} className="space-y-1">
              <button
                type="button"
                disabled={!canSelect || submittingVote}
                onClick={() => handleToggleOption(row.optionId)}
                className={`relative w-full min-h-[48px] rounded-xl border px-3.5 py-2.5 text-left transition-colors overflow-hidden ${
                  canSelect ? 'cursor-pointer' : 'cursor-default'
                } ${
                  isPicked
                    ? 'border-[#0B5D3B] bg-[#EAF4EE]/50'
                    : showWinnerHighlight
                      ? 'border-[#0B5D3B]/50 bg-[#EAF4EE]/30'
                      : 'border-[#E3E9E4] bg-[#F7F8F5]'
                }`}
              >
                {/* Progress Fill */}
                {resultsVisible && (
                  <div
                    className={`absolute inset-y-0 left-0 transition-all duration-300 ${
                      showWinnerHighlight
                        ? 'bg-[#0B5D3B]/15'
                        : 'bg-[#0B5D3B]/10'
                    }`}
                    style={{ width: `${row.percentage}%` }}
                  />
                )}

                <div className="relative flex items-center justify-between gap-2.5">
                  <div className="flex items-center gap-2.5 min-w-0">
                    {effectiveStatus === 'open' && (
                      <span
                        className={`w-5 h-5 ${
                          poll.multi ? 'rounded-md' : 'rounded-full'
                        } border-2 flex items-center justify-center shrink-0 ${
                          isPicked
                            ? 'border-[#0B5D3B] bg-[#0B5D3B] text-white'
                            : 'border-[#CBD5CF] bg-white'
                        }`}
                      >
                        {isPicked && <Check className="w-3 h-3" strokeWidth={3} />}
                      </span>
                    )}
                    <span className="text-sm font-bold text-[#14201A] break-words">
                      {row.label}
                    </span>
                    {isMySavedChoice && (
                      <span className="rounded-full bg-[#0B5D3B] text-white px-2 py-0.5 text-[10px] font-bold shrink-0">
                        {bi('আপনার ভোট', 'Your vote')}
                      </span>
                    )}
                    {showWinnerHighlight && (
                      <span className="rounded-full bg-[#FFF7ED] text-[#C2410C] border border-[#F97316]/30 px-2 py-0.5 text-[10px] font-bold shrink-0">
                        {bi('সর্বাধিক', 'Winner')}
                      </span>
                    )}
                  </div>

                  {resultsVisible && (
                    <span className="text-xs sm:text-sm font-extrabold text-[#14201A] tabular-nums shrink-0">
                      {row.count} ({row.percentage}%)
                    </span>
                  )}
                </div>
              </button>

              {/* Open Poll Voters Under Each Option */}
              {!poll.secret && resultsVisible && optionVoters.length > 0 && (
                <div className="px-2 flex flex-wrap gap-1">
                  {optionVoters.map((name, idx) => (
                    <span
                      key={`${row.optionId}-v-${idx}`}
                      className="rounded-full bg-[#F7F8F5] border border-[#E3E9E4] px-2 py-0.5 text-[11px] font-medium text-[#5B6B62]"
                    >
                      {name}
                    </span>
                  ))}
                </div>
              )}
            </div>
          );
        })}
      </div>

      {/* Voting CTA / Status Note */}
      {effectiveStatus === 'open' && (
        <div className="space-y-2">
          {votePerm.allowed ? (
            <button
              type="button"
              disabled={
                submittingVote ||
                !isOnline ||
                selectedIds.length === 0 ||
                (hasVoted && !mySelectionChanged)
              }
              onClick={() => void handleSubmitVote()}
              className="w-full min-h-[48px] px-4 rounded-xl bg-[#0B5D3B] hover:bg-[#063D27] text-white font-bold text-sm sm:text-base inline-flex items-center justify-center gap-2 transition-colors disabled:opacity-50 cursor-pointer"
            >
              {submittingVote ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <Vote className="w-4 h-4" />
              )}
              <span>
                {hasVoted
                  ? bi('ভোট বদলান', 'Update vote')
                  : bi('ভোট দিন', 'Submit vote')}
              </span>
            </button>
          ) : votePerm.reason === 'already_voted' ? (
            <div className="rounded-xl bg-[#EAF4EE]/60 border border-[#0B5D3B]/15 px-3.5 py-2.5 flex items-center gap-2 text-xs font-semibold text-[#0B5D3B]">
              <CheckCircle2 className="w-4 h-4 shrink-0" />
              <span>
                {bi(
                  'আপনি ভোট দিয়েছেন ✓ (এই ভোটে মত বদলানো যাবে না)',
                  'You have voted ✓ (vote changes disabled for this poll)'
                )}
              </span>
            </div>
          ) : (
            <div className="rounded-xl bg-[#F7F8F5] border border-[#E3E9E4] px-3.5 py-2.5 text-xs font-medium text-[#5B6B62]">
              {votePerm.reason === 'offline'
                ? bi(
                    'অফলাইন সদস্যরা ভোট দিতে পারবেন না — অ্যাপ অ্যাকাউন্ট যুক্ত করুন।',
                    'Offline members cannot vote — claim an app account first.'
                  )
                : bi(
                    'শুধু সক্রিয় অ্যাপ সদস্যরা ভোট দিতে পারবেন।',
                    'Only active app members can vote.'
                  )}
            </div>
          )}

          {!resultsVisible && (
            <div className="flex items-center gap-1.5 text-xs font-medium text-[#5B6B62]">
              <EyeOff className="w-3.5 h-3.5 shrink-0" />
              <span>
                {bi(
                  'ভোট শেষ হলে ফলাফল সবাই দেখতে পাবেন।',
                  'Results will be visible after the poll closes.'
                )}
              </span>
            </div>
          )}
        </div>
      )}

      {/* Turnout & Outcome Summary */}
      {(effectiveStatus === 'open' || effectiveStatus === 'closed') && (
        <div className="pt-2 border-t border-[#E3E9E4] space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs font-semibold text-[#5B6B62] tabular-nums">
            <span>
              {bi(
                `ভোট দিয়েছেন: ${computed.totalBallots}/${Math.max(turnoutDenominator, computed.totalBallots)} জন (${computed.turnoutPct}%)`,
                `Turnout: ${computed.totalBallots}/${Math.max(turnoutDenominator, computed.totalBallots)} (${computed.turnoutPct}%)`
              )}
            </span>
            {nonVoters.length > 0 && (
              <button
                type="button"
                onClick={() => setShowNonVoters((v) => !v)}
                className="text-[#0B5D3B] hover:underline font-bold cursor-pointer"
              >
                {showNonVoters
                  ? bi('লুকান', 'Hide')
                  : bi(
                      `এখনো দেননি: ${nonVoters.length} জন`,
                      `Not voted: ${nonVoters.length}`
                    )}
              </button>
            )}
          </div>

          {showNonVoters && nonVoters.length > 0 && (
            <div className="rounded-xl bg-[#F7F8F5] border border-[#E3E9E4] p-3 flex flex-wrap gap-1.5">
              {nonVoters.map((m) => (
                <span
                  key={m.id}
                  className="rounded-full bg-white border border-[#E3E9E4] px-2.5 py-1 text-xs font-medium text-[#14201A]"
                >
                  {m.name}
                </span>
              ))}
            </div>
          )}

          {/* Closed Outcome Callouts */}
          {effectiveStatus === 'closed' && (
            <>
              {computed.totalBallots === 0 ? (
                <div className="rounded-xl bg-[#F7F8F5] border border-[#E3E9E4] px-3.5 py-2.5 text-xs sm:text-sm font-semibold text-[#5B6B62]">
                  {bi('কোনো ভোট পড়েনি।', 'No votes were cast.')}
                </div>
              ) : computed.isTie ? (
                <div className="rounded-xl bg-[#FFFBEB] border border-[#D97706]/30 px-3.5 py-2.5 text-xs sm:text-sm font-semibold text-[#92400E]">
                  {poll.type === 'election'
                    ? bi(
                        'সমান ভোট হয়েছে — কোনো ম্যানেজার পরিবর্তন হয়নি। আবার ভোট নিতে পারেন।',
                        'It’s a tie — no manager change occurred. You can run a new election.'
                      )
                    : bi('সমান ভোট হয়েছে।', 'Poll ended in a tie.')}
                </div>
              ) : poll.type === 'election' && !computed.quorumMet ? (
                <div className="rounded-xl bg-[#FFFBEB] border border-[#D97706]/30 px-3.5 py-2.5 text-xs sm:text-sm font-semibold text-[#92400E]">
                  {bi(
                    `ন্যূনতম ভোট (কোরাম ${computed.quorumRequired} জন) পূর্ণ হয়নি — ম্যানেজার পরিবর্তন হয়নি।`,
                    `Quorum (${computed.quorumRequired} votes) not reached — no manager change occurred.`
                  )}
                </div>
              ) : winnerOption ? (
                <div className="rounded-xl bg-[#EAF4EE] border border-[#0B5D3B]/20 px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs sm:text-sm font-bold text-[#063D27]">
                  <span className="inline-flex items-center gap-2">
                    <CheckCircle2 className="w-4 h-4 text-[#0B5D3B] shrink-0" />
                    <span>
                      {poll.type === 'election'
                        ? bi(
                            `নির্বাচিত জয়ী: ${winnerOption.label}`,
                            `Election winner: ${winnerOption.label}`
                          )
                        : bi(
                            `চূড়ান্ত ফলাফল: ${winnerOption.label}`,
                            `Winning option: ${winnerOption.label}`
                          )}
                    </span>
                  </span>
                  {poll.templateKey === 'special_meal' &&
                    onApplySpecialMealClick &&
                    myMember &&
                    myMember.status === 'active' &&
                    !myMember.isOffline &&
                    (isActiveManager || myMember.isHelper) && (
                      <button
                        type="button"
                        disabled={!isOnline}
                        onClick={() =>
                          onApplySpecialMealClick(poll, winnerOption.label)
                        }
                        className="min-h-[38px] px-3 rounded-xl bg-[#F97316] hover:bg-[#EA580C] text-white text-xs font-bold inline-flex items-center gap-1.5 disabled:opacity-50 cursor-pointer"
                      >
                        <Sparkles className="w-3.5 h-3.5" />
                        <span>{bi('মেনুতে যোগ করুন', 'Add to menu')}</span>
                      </button>
                    )}
                </div>
              ) : null}
            </>
          )}
        </div>
      )}

      {/* Action Buttons Row (Manager / Creator / Share) */}
      {(isActiveManager ||
        deletable ||
        effectiveStatus === 'open' ||
        effectiveStatus === 'closed') && (
        <div className="pt-2 border-t border-[#E3E9E4] flex flex-wrap items-center gap-2">
          {isActiveManager && effectiveStatus === 'draft' && (
            <button
              type="button"
              disabled={!isOnline || workingAction !== null}
              onClick={() => void handlePublish()}
              className="min-h-[42px] px-3.5 rounded-xl bg-[#0B5D3B] hover:bg-[#063D27] text-white text-xs sm:text-sm font-bold inline-flex items-center gap-1.5 disabled:opacity-50 cursor-pointer"
            >
              {workingAction === 'publish' ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <Send className="w-4 h-4" />
              )}
              <span>{bi('প্রকাশ করুন', 'Publish')}</span>
            </button>
          )}

          {isActiveManager && effectiveStatus === 'open' && nonVoters.length > 0 && (
            <button
              type="button"
              disabled={!isOnline || workingAction !== null || reminderCooldownMinsLeft > 0}
              onClick={() => void handleSendReminder()}
              className="min-h-[42px] px-3.5 rounded-xl bg-[#FFF7ED] hover:bg-[#FFEDD5] text-[#C2410C] border border-[#F97316]/25 text-xs sm:text-sm font-bold inline-flex items-center gap-1.5 disabled:opacity-50 cursor-pointer tabular-nums"
            >
              {workingAction === 'remind' ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <BellRing className="w-4 h-4" />
              )}
              <span>
                {reminderCooldownMinsLeft > 0
                  ? bi(
                      `রিমাইন্ডার (${reminderCooldownMinsLeft}মি.)`,
                      `Reminder (${reminderCooldownMinsLeft}m)`
                    )
                  : bi('রিমাইন্ডার পাঠান', 'Remind non-voters')}
              </span>
            </button>
          )}

          {isActiveManager && effectiveStatus === 'open' && (
            <button
              type="button"
              disabled={!isOnline || workingAction !== null}
              onClick={() => void handleCloseEarly()}
              className="min-h-[42px] px-3.5 rounded-xl border border-[#E3E9E4] hover:bg-[#F7F8F5] text-[#14201A] text-xs sm:text-sm font-semibold inline-flex items-center gap-1.5 disabled:opacity-50 cursor-pointer"
            >
              {workingAction === 'close' ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <Check className="w-4 h-4 text-[#0B5D3B]" />
              )}
              <span>{bi('ভোট শেষ করুন', 'Close poll')}</span>
            </button>
          )}

          {isActiveManager &&
            (effectiveStatus === 'open' || effectiveStatus === 'closed') && (
              <button
                type="button"
                disabled={!isOnline || workingAction !== null}
                onClick={() => onExtendClick(poll)}
                className="min-h-[42px] px-3.5 rounded-xl border border-[#E3E9E4] hover:bg-[#F7F8F5] text-[#14201A] text-xs sm:text-sm font-semibold inline-flex items-center gap-1.5 disabled:opacity-50 cursor-pointer"
              >
                <Clock className="w-4 h-4 text-[#0B5D3B]" />
                <span>{bi('সময় বাড়ান', 'Extend deadline')}</span>
              </button>
            )}

          {(effectiveStatus === 'open' || effectiveStatus === 'closed') &&
            myMember &&
            myMember.status === 'active' &&
            !myMember.isOffline &&
            mess.chatEnabled !== false &&
            (!mess.chatManagerOnly || isActiveManager) && (
              <button
                type="button"
                disabled={!isOnline || workingAction !== null}
                onClick={() => void onShareToChat(poll)}
                className="min-h-[42px] px-3.5 rounded-xl border border-[#E3E9E4] hover:bg-[#EAF4EE]/60 text-[#0B5D3B] text-xs sm:text-sm font-semibold inline-flex items-center gap-1.5 disabled:opacity-50 cursor-pointer"
              >
                <MessageCircle className="w-4 h-4" />
                <span>{bi('চ্যাটে শেয়ার', 'Share to chat')}</span>
              </button>
            )}

          {isActiveManager &&
            (effectiveStatus === 'draft' || effectiveStatus === 'open') && (
              <button
                type="button"
                disabled={!isOnline || workingAction !== null}
                onClick={() => onCancelClick(poll)}
                className="min-h-[42px] px-3.5 rounded-xl border border-[#DC2626]/30 hover:bg-[#FEF2F2] text-[#DC2626] text-xs sm:text-sm font-semibold inline-flex items-center gap-1.5 disabled:opacity-50 cursor-pointer"
              >
                <XCircle className="w-4 h-4" />
                <span>{bi('বাতিল', 'Cancel')}</span>
              </button>
            )}

          {deletable && (
            <button
              type="button"
              disabled={!isOnline || workingAction !== null}
              onClick={() => onDeleteClick(poll)}
              className="min-h-[42px] px-3.5 rounded-xl border border-[#DC2626]/30 hover:bg-[#FEF2F2] text-[#DC2626] text-xs sm:text-sm font-semibold inline-flex items-center gap-1.5 disabled:opacity-50 cursor-pointer ml-auto"
            >
              <Trash2 className="w-4 h-4" />
              <span>{bi('মুছুন', 'Delete')}</span>
            </button>
          )}
        </div>
      )}
    </article>
  );
};

export const PollsPage: React.FC = () => {
  const { user, profile, authReady } = useAuth();
  const {
    messes,
    selectedMess,
    members,
    messesLoading,
    membersLoading,
    membersReady,
    selectMess,
    patchLocalMess,
    refreshMembers,
    refreshMesses,
  } = useMess();
  const { isOnline } = useOfflineSync();
  const { lang, bi, t } = usePreferences();
  const { showToast } = useToast();
  const navigate = useNavigate();
  const location = useLocation();
  const [searchParams, setSearchParams] = useSearchParams();

  const urlMessId = searchParams.get('mess');
  const urlPollId = searchParams.get('poll');
  const urlTab = searchParams.get('tab');
  const urlTemplate = searchParams.get('template');

  useEffect(() => {
    if (!urlMessId || messesLoading) return;
    if (selectedMess?.id === urlMessId) return;
    const target = messes.find((m) => m.id === urlMessId);
    if (target && target.myStatus === 'active' && !target.closed && !target.deactivated) {
      void selectMess(urlMessId);
    }
  }, [urlMessId, messesLoading, selectedMess?.id, messes, selectMess]);

  const [activeTab, setActiveTab] = useState<PollsTab>(
    urlTab === 'election' ? 'election' : 'polls'
  );
  useEffect(() => {
    if (urlTab === 'election') setActiveTab('election');
  }, [urlTab]);

  const [polls, setPolls] = useState<Poll[]>([]);
  const [pollsReady, setPollsReady] = useState(false);
  const [activeHandover, setActiveHandover] = useState<HandoverRecord | null>(null);
  const [roleHistory, setRoleHistory] = useState<RoleHistoryEntry[]>([]);
  const [inactiveRequests, setInactiveRequests] = useState<InactiveElectionRequest[]>([]);
  const [nowMs, setNowMs] = useState(() => Date.now());

  // Tick every 30s for live countdowns & expired-poll detection
  useEffect(() => {
    const id = window.setInterval(() => setNowMs(Date.now()), 30_000);
    return () => window.clearInterval(id);
  }, []);

  const messId = selectedMess?.id ?? '';
  const isLeft = selectedMess?.myStatus === 'left';
  const isDeactivated = Boolean(selectedMess?.deactivated);
  const isActiveManager = Boolean(
    selectedMess &&
      selectedMess.myRole === 'manager' &&
      selectedMess.myStatus === 'active' &&
      !selectedMess.deactivated
  );

  // Subscribe to polls, active handover, role history, and inactivity requests
  useEffect(() => {
    if (!user || !messId) {
      setPolls([]);
      setPollsReady(true);
      setActiveHandover(null);
      setRoleHistory([]);
      setInactiveRequests([]);
      return;
    }

    setPollsReady(false);
    const unsubPolls = subscribeMessPolls({
      messId,
      onData: (list) => {
        setPolls(list);
        setPollsReady(true);
      },
      onError: () => setPollsReady(true),
    });
    const unsubHandover = subscribeActiveHandover({
      messId,
      onData: setActiveHandover,
    });
    const unsubHistory = subscribeRoleHistory({
      messId,
      onData: setRoleHistory,
    });
    const unsubInactive = subscribeInactiveRequests({
      messId,
      onData: setInactiveRequests,
    });

    return () => {
      unsubPolls();
      unsubHandover();
      unsubHistory();
      unsubInactive();
    };
  }, [user?.uid, messId]);

  const myMember = useMemo(
    () => (user ? members.find((m) => m.uid === user.uid) ?? null : null),
    [members, user]
  );
  const myName =
    myMember?.name || profile?.name || user?.displayName || bi('সদস্য', 'Member');

  const eligibleVoters = useMemo(() => getEligibleVoters(members), [members]);
  const currentManager = useMemo(
    () => members.find((m) => m.status === 'active' && m.role === 'manager') ?? null,
    [members]
  );
  const currentHelper = useMemo(
    () => members.find((m) => m.status === 'active' && m.isHelper) ?? null,
    [members]
  );

  // Lazy auto-close expired open polls once per poll id
  const autoClosedPollIdsRef = useRef<Set<string>>(new Set());
  useEffect(() => {
    if (!selectedMess || !user || !pollsReady || !isOnline || isLeft || isDeactivated) {
      return;
    }
    if (!myMember || myMember.status !== 'active' || myMember.isOffline) return;

    for (const poll of polls) {
      if (
        poll.status === 'open' &&
        poll.deadlineAtMs > 0 &&
        nowMs >= poll.deadlineAtMs &&
        !autoClosedPollIdsRef.current.has(poll.id)
      ) {
        autoClosedPollIdsRef.current.add(poll.id);
        void closePoll({
          messId: selectedMess.id,
          messName: selectedMess.name,
          poll,
          members,
          actorUid: user.uid,
          actorName: myName,
          isManager: isActiveManager,
          isLazyAutoClose: true,
        });
      }
    }
  }, [
    selectedMess,
    user,
    pollsReady,
    polls,
    nowMs,
    isOnline,
    isLeft,
    isDeactivated,
    myMember,
    members,
    myName,
    isActiveManager,
  ]);

  // Auto-finalize scheduled handover if Dhaka date has arrived
  const finalizedHandoverKeyRef = useRef<string | null>(null);
  useEffect(() => {
    if (!selectedMess || !user || !activeHandover || !isOnline || isDeactivated) {
      return;
    }
    if (activeHandover.status !== 'scheduled') return;
    if (
      activeHandover.toUid !== user.uid &&
      activeHandover.fromUid !== user.uid &&
      !isActiveManager
    ) {
      return;
    }
    const todayYMD = getTodayDhakaYMD();
    if (activeHandover.effectiveFrom && todayYMD < activeHandover.effectiveFrom) {
      return;
    }
    const key = `${activeHandover.messId}_${activeHandover.effectiveFrom ?? 'now'}`;
    if (finalizedHandoverKeyRef.current === key) return;
    finalizedHandoverKeyRef.current = key;

    void finalizeScheduledHandover({
      mess: selectedMess,
      handover: activeHandover,
      members,
      actorUid: user.uid,
      actorName: myName,
    }).then(async (done) => {
      if (done) {
        await Promise.all([
          refreshMembers(selectedMess.id),
          refreshMesses(selectedMess.id),
        ]);
        showToast(bi('নির্ধারিত ম্যানেজার হস্তান্তর সম্পন্ন হয়েছে ✓', 'Scheduled manager handover completed ✓'));
      }
    });
  }, [
    selectedMess,
    user,
    activeHandover,
    isOnline,
    isDeactivated,
    isActiveManager,
    members,
    myName,
    refreshMembers,
    refreshMesses,
    showToast,
    bi,
  ]);

  // Scroll to deep-linked poll card once ready
  useEffect(() => {
    if (!urlPollId || !pollsReady) return;
    const el = document.getElementById(`poll-card-${urlPollId}`);
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }
  }, [urlPollId, pollsReady, polls.length]);

  // Check if there is an unclaimed election win awaiting winner's decision
  const pendingElectionWinPoll = useMemo(() => {
    if (!pollsReady || !currentManager?.uid) return null;
    const closedWins = polls
      .filter(
        (p) =>
          p.type === 'election' &&
          p.status === 'closed' &&
          !p.isTie &&
          p.quorumMet === true &&
          Boolean(p.winnerUid) &&
          p.winnerUid !== currentManager.uid
      )
      .sort((a, b) => b.closedAtMs - a.closedAtMs);

    if (closedWins.length === 0) return null;
    const latestWin = closedWins[0];
    if (
      activeHandover &&
      activeHandover.pollId === latestWin.id &&
      (activeHandover.status === 'completed' ||
        activeHandover.status === 'scheduled' ||
        activeHandover.status === 'declined' ||
        activeHandover.status === 'cancelled')
    ) {
      return null;
    }
    // Check winner is still active non-offline app member
    const winnerActive = members.some(
      (m) => m.uid === latestWin.winnerUid && m.status === 'active' && !m.isOffline
    );
    return winnerActive ? latestWin : null;
  }, [pollsReady, polls, currentManager?.uid, activeHandover, members]);

  const declinedElectionPoll = useMemo(() => {
    if (!activeHandover || activeHandover.status !== 'declined' || !activeHandover.pollId) {
      return null;
    }
    return polls.find((p) => p.id === activeHandover.pollId) ?? null;
  }, [activeHandover, polls]);

  const runnerUpMember = useMemo(() => {
    if (!declinedElectionPoll?.runnerUpUid || !currentManager?.uid) return null;
    if (declinedElectionPoll.runnerUpUid === currentManager.uid) return null;
    return (
      members.find(
        (m) =>
          m.uid === declinedElectionPoll.runnerUpUid &&
          m.status === 'active' &&
          !m.isOffline
      ) ?? null
    );
  }, [declinedElectionPoll, currentManager?.uid, members]);

  // 30-day inactivity status
  const inactivityStatus = useMemo(
    () =>
      selectedMess
        ? isManagerInactive30Days(selectedMess, nowMs)
        : { inactive: false, daysInactive: 0, lastActiveMs: 0 },
    [selectedMess, nowMs]
  );

  const activeInactiveRequestsForCurrentMgr = useMemo(() => {
    if (!currentManager?.uid) return [];
    const activeNonMgrUids = new Set(
      eligibleVoters
        .filter((m) => m.uid && m.uid !== currentManager.uid)
        .map((m) => m.uid as string)
    );
    return inactiveRequests.filter(
      (r) => r.managerUid === currentManager.uid && activeNonMgrUids.has(r.uid)
    );
  }, [inactiveRequests, currentManager?.uid, eligibleVoters]);

  const myInactiveRequested = Boolean(
    user && activeInactiveRequestsForCurrentMgr.some((r) => r.uid === user.uid)
  );

  // Create Poll Modal State
  const [createOpen, setCreateOpen] = useState(false);
  const [formType, setFormType] = useState<PollType>('general');
  const [formTemplateKey, setFormTemplateKey] = useState<PollTemplateKey | null>(null);
  const [formQuestion, setFormQuestion] = useState('');
  const [formOptions, setFormOptions] = useState<string[]>(['', '']);
  const [formCandidateUids, setFormCandidateUids] = useState<string[]>([]);
  const [formMulti, setFormMulti] = useState(false);
  const [formSecret, setFormSecret] = useState(false);
  const [formVisibility, setFormVisibility] = useState<PollVisibility>('live');
  const [formAllowChange, setFormAllowChange] = useState(true);
  const [formDeadlineDate, setFormDeadlineDate] = useState(() =>
    addDaysYMD(getTodayDhakaYMD(), 1)
  );
  const [formDeadlineTime, setFormDeadlineTime] = useState('22:00');
  const [formEffectiveMode, setFormEffectiveMode] = useState<'immediate' | 'next_month' | 'custom'>('immediate');
  const [formEffectiveCustomDate, setFormEffectiveCustomDate] = useState('');
  const [formQuorum, setFormQuorum] = useState(1);
  const [formSaveDraft, setFormSaveDraft] = useState(false);
  const [creatingPoll, setCreatingPoll] = useState(false);
  const [createError, setCreateError] = useState<string | null>(null);

  // Settings modal (`pollMemberCreate`)
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [memberCreateInput, setMemberCreateInput] = useState(false);
  const [savingSettings, setSavingSettings] = useState(false);
  const [settingsError, setSettingsError] = useState<string | null>(null);

  // Extend deadline modal
  const [extendTarget, setExtendTarget] = useState<Poll | null>(null);
  const [extendDate, setExtendDate] = useState('');
  const [extendTime, setExtendTime] = useState('');
  const [extending, setExtending] = useState(false);
  const [extendError, setExtendError] = useState<string | null>(null);

  // Cancel poll modal
  const [cancelTarget, setCancelTarget] = useState<Poll | null>(null);
  const [cancelReason, setCancelReason] = useState('');
  const [cancelling, setCancelling] = useState(false);
  const [cancelError, setCancelError] = useState<string | null>(null);

  // Delete poll confirm modal
  const [deleteTarget, setDeleteTarget] = useState<Poll | null>(null);
  const [deletingPoll, setDeletingPoll] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  // Direct manager transfer modal
  const [transferOpen, setTransferOpen] = useState(false);
  const [transferTargetUid, setTransferTargetUid] = useState('');
  const [transferScheduleMode, setTransferScheduleMode] = useState<'immediate' | 'next_month' | 'custom'>('immediate');
  const [transferCustomDate, setTransferCustomDate] = useState('');
  const [submittingTransfer, setSubmittingTransfer] = useState(false);
  const [transferError, setTransferError] = useState<string | null>(null);

  // Handover response / decline reason / inactivity request busy
  const [declineReason, setDeclineReason] = useState('');
  const [showDeclineBox, setShowDeclineBox] = useState(false);
  const [handoverBusy, setHandoverBusy] = useState(false);
  const [requestingInactiveElection, setRequestingInactiveElection] = useState(false);

  // Apply winning special_meal poll to menu modal
  const [specialMealTarget, setSpecialMealTarget] = useState<{
    poll: Poll;
    dish: string;
  } | null>(null);
  const [specialMealDate, setSpecialMealDate] = useState(() => getTodayDhakaYMD());
  const [specialMealSlot, setSpecialMealSlot] = useState<MealSlot>('lunch');
  const [specialMealNotify, setSpecialMealNotify] = useState(true);
  const [savingSpecialMeal, setSavingSpecialMeal] = useState(false);
  const [specialMealError, setSpecialMealError] = useState<string | null>(null);

  const todayYMD = getTodayDhakaYMD();
  const nextMessMonthStartYMD = selectedMess
    ? findNextMessMonthStartYMD(selectedMess.monthStartDay, todayYMD)
    : addDaysYMD(todayYMD, 1);

  const openCreateModal = (presetTemplate?: PollTemplateDefinition | null) => {
    const defaultDeadlineParts = msToDhakaDateTimeParts(
      Date.now() + (presetTemplate?.type === 'election' ? 48 : 24) * 3600_000
    );
    const defaultQuorum = Math.max(1, Math.ceil(Math.max(1, eligibleVoters.length) / 2));

    setCreateError(null);
    setFormSaveDraft(false);
    setFormAllowChange(true);
    setFormVisibility('live');
    setFormDeadlineDate(defaultDeadlineParts.ymd);
    setFormDeadlineTime(defaultDeadlineParts.hhmm);
    setFormEffectiveMode('immediate');
    setFormEffectiveCustomDate(nextMessMonthStartYMD);
    setFormQuorum(defaultQuorum);

    if (presetTemplate && (presetTemplate.type !== 'election' || isActiveManager)) {
      setFormType(presetTemplate.type);
      setFormTemplateKey(presetTemplate.key);
      setFormQuestion(
        lang === 'en' ? presetTemplate.questionEn : presetTemplate.questionBn
      );
      setFormSecret(presetTemplate.defaultSecret);
      setFormMulti(presetTemplate.defaultMulti);
      if (presetTemplate.type === 'election') {
        setFormOptions(['', '']);
        setFormCandidateUids(
          eligibleVoters
            .map((m) => m.uid)
            .filter((u): u is string => Boolean(u))
            .slice(0, POLL_CONSTRAINTS.MAX_OPTIONS)
        );
      } else {
        const opts =
          lang === 'en' ? presetTemplate.optionsEn : presetTemplate.optionsBn;
        setFormOptions(opts.length >= 2 ? [...opts] : ['', '']);
        setFormCandidateUids([]);
      }
    } else {
      setFormType('general');
      setFormTemplateKey(null);
      setFormQuestion('');
      setFormOptions(['', '']);
      setFormCandidateUids([]);
      setFormMulti(false);
      setFormSecret(false);
    }

    setCreateOpen(true);
  };

  const urlTemplateHandledRef = useRef(false);
  useEffect(() => {
    if (urlTemplateHandledRef.current) return;
    if (urlTemplate !== 'special_meal') return;
    if (!selectedMess || messesLoading || !membersReady || !user || isLeft || isDeactivated) return;
    if (!canCreatePoll({ member: myMember, mess: selectedMess })) return;
    const tpl = POLL_TEMPLATES.find((item) => item.key === 'special_meal');
    if (!tpl) return;
    urlTemplateHandledRef.current = true;
    openCreateModal(tpl);
    const next = new URLSearchParams(searchParams);
    next.delete('template');
    setSearchParams(next, { replace: true });
  }, [
    urlTemplate,
    selectedMess,
    messesLoading,
    membersReady,
    user,
    isLeft,
    isDeactivated,
    myMember,
    searchParams,
    setSearchParams,
  ]);

  const handleOpenSpecialMealApply = (poll: Poll, dish: string) => {
    setSpecialMealError(null);
    setSpecialMealTarget({ poll, dish: dish.slice(0, MENU_CONSTRAINTS.DISH_MAX) });
    setSpecialMealDate(getTodayDhakaYMD());
    setSpecialMealSlot('lunch');
    setSpecialMealNotify(true);
  };

  const handleSaveSpecialMealToMenu = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedMess || !user || !specialMealTarget || savingSpecialMeal) return;
    if (!isOnline) {
      setSpecialMealError(t('common.offlineDisabled'));
      return;
    }
    if (!isValidYMD(specialMealDate)) {
      setSpecialMealError(bi('সঠিক তারিখ দিন।', 'Enter a valid date.'));
      return;
    }
    setSavingSpecialMeal(true);
    setSpecialMealError(null);
    try {
      await saveMenuOverride({
        messId: selectedMess.id,
        messName: selectedMess.name,
        date: specialMealDate,
        breakfast:
          specialMealSlot === 'breakfast' ? specialMealTarget.dish : undefined,
        lunch: specialMealSlot === 'lunch' ? specialMealTarget.dish : undefined,
        dinner: specialMealSlot === 'dinner' ? specialMealTarget.dish : undefined,
        specialFlags: {
          breakfast: specialMealSlot === 'breakfast',
          lunch: specialMealSlot === 'lunch',
          dinner: specialMealSlot === 'dinner',
        },
        linkedPollId: specialMealTarget.poll.id,
        actorUid: user.uid,
        actorName: myName,
        isManager: isActiveManager,
        members,
        notifySpecial: specialMealNotify,
        preserveOtherSlots: true,
      });
      setSpecialMealTarget(null);
      showToast(
        bi(
          'বিশেষ খাবার মেনুতে যোগ হয়েছে ✓',
          'Special meal added to menu ✓'
        )
      );
    } catch (err) {
      console.error('Apply special meal poll failed:', err);
      const msg = getSafeUiErrorMessage(
        err,
        bi('মেনুতে যোগ করা যায়নি।', 'Could not add to menu.'),
        lang
      );
      setSpecialMealError(msg);
      showToast(msg, 'error');
    } finally {
      setSavingSpecialMeal(false);
    }
  };

  const handleApplyTemplateChip = (tpl: PollTemplateDefinition | null) => {
    if (!tpl) {
      setFormType('general');
      setFormTemplateKey(null);
      setFormQuestion('');
      setFormOptions(['', '']);
      setFormCandidateUids([]);
      setFormMulti(false);
      setFormSecret(false);
      return;
    }
    if (tpl.type === 'election' && !isActiveManager) return;
    setFormType(tpl.type);
    setFormTemplateKey(tpl.key);
    setFormQuestion(lang === 'en' ? tpl.questionEn : tpl.questionBn);
    setFormSecret(tpl.defaultSecret);
    setFormMulti(tpl.defaultMulti);
    if (tpl.type === 'election') {
      setFormCandidateUids(
        eligibleVoters
          .map((m) => m.uid)
          .filter((u): u is string => Boolean(u))
          .slice(0, POLL_CONSTRAINTS.MAX_OPTIONS)
      );
    } else {
      const opts = lang === 'en' ? tpl.optionsEn : tpl.optionsBn;
      setFormOptions(opts.length >= 2 ? [...opts] : ['', '']);
    }
  };

  const handleCreatePollSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedMess || !user || creatingPoll) return;
    if (!isOnline) {
      setCreateError(t('common.offlineDisabled'));
      return;
    }

    const cleanQ = formQuestion.trim();
    if (!cleanQ) {
      setCreateError(bi('ভোটের প্রশ্ন লিখুন।', 'Please write the poll question.'));
      return;
    }

    if (!isValidYMD(formDeadlineDate) || !isValidHHMM(formDeadlineTime)) {
      setCreateError(bi('সঠিক শেষ সময় দিন।', 'Enter a valid deadline date & time.'));
      return;
    }

    const deadlineMs = dhakaDateTimeToMs(formDeadlineDate, formDeadlineTime);
    if (deadlineMs <= Date.now() + 60000) {
      setCreateError(
        bi('শেষ সময় অবশ্যই ভবিষ্যতের হতে হবে।', 'Deadline must be in the future.')
      );
      return;
    }

    let optionsPayload: Array<{ label: string; memberId?: string | null }> = [];
    if (formType === 'election') {
      const selectedMembers = eligibleVoters.filter(
        (m) => m.uid && formCandidateUids.includes(m.uid)
      );
      if (
        selectedMembers.length < POLL_CONSTRAINTS.MIN_OPTIONS ||
        selectedMembers.length > POLL_CONSTRAINTS.MAX_OPTIONS
      ) {
        setCreateError(
          bi(
            'নির্বাচনে ২ থেকে ৬ জন সক্রিয় অ্যাপ সদস্য নির্বাচন করুন।',
            'Select 2 to 6 active app members as candidates.'
          )
        );
        return;
      }
      optionsPayload = selectedMembers.map((m) => ({
        label: m.name,
        memberId: m.uid,
      }));
    } else {
      const cleaned = formOptions
        .map((o) => o.trim().slice(0, POLL_CONSTRAINTS.OPTION_LABEL_MAX))
        .filter((o) => o.length > 0);
      if (
        cleaned.length < POLL_CONSTRAINTS.MIN_OPTIONS ||
        cleaned.length > POLL_CONSTRAINTS.MAX_OPTIONS
      ) {
        setCreateError(bi('২ থেকে ৬টি অপশন দিন।', 'Provide 2 to 6 options.'));
        return;
      }
      optionsPayload = cleaned.map((label) => ({ label, memberId: null }));
    }

    let effectiveFrom: string | null = null;
    if (formType === 'election' && formEffectiveMode === 'next_month') {
      effectiveFrom = nextMessMonthStartYMD;
    } else if (formType === 'election' && formEffectiveMode === 'custom') {
      if (!isValidYMD(formEffectiveCustomDate) || formEffectiveCustomDate <= todayYMD) {
        setCreateError(
          bi('কার্যকরের তারিখ আগামীকাল বা পরের কোনো দিন দিন।', 'Effective date must be a future date.')
        );
        return;
      }
      effectiveFrom = formEffectiveCustomDate;
    }

    setCreatingPoll(true);
    setCreateError(null);
    try {
      await createPoll({
        messId: selectedMess.id,
        messName: selectedMess.name,
        type: formType,
        templateKey: formTemplateKey,
        question: cleanQ,
        options: optionsPayload,
        multi: formType === 'election' ? false : formMulti,
        secret: formSecret,
        resultVisibility: formVisibility,
        allowVoteChange: formAllowChange,
        publishNow: isActiveManager ? !formSaveDraft : true,
        deadlineAtMs: deadlineMs,
        quorum: formType === 'election' ? formQuorum : null,
        effectiveFrom,
        actorUid: user.uid,
        actorName: myName,
        isManager: isActiveManager,
        members,
      });
      setCreateOpen(false);
      showToast(
        formSaveDraft && isActiveManager
          ? bi('খসড়া হিসেবে সংরক্ষিত হয়েছে ✓', 'Saved as draft ✓')
          : bi('ভোট চালু হয়েছে ✓', 'Poll created ✓')
      );
    } catch (err) {
      setCreateError(
        getSafeUiErrorMessage(
          err,
          bi('ভোট তৈরি করা যায়নি। আবার চেষ্টা করুন।', 'Could not create poll. Please try again.'),
          lang
        )
      );
    } finally {
      setCreatingPoll(false);
    }
  };

  const handleSavePollSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedMess || !isActiveManager || savingSettings) return;
    if (!isOnline) {
      setSettingsError(t('common.offlineDisabled'));
      return;
    }
    setSavingSettings(true);
    setSettingsError(null);
    try {
      await updateMessPollSettings({
        messId: selectedMess.id,
        pollMemberCreate: memberCreateInput,
      });
      patchLocalMess(selectedMess.id, { pollMemberCreate: memberCreateInput });
      setSettingsOpen(false);
      showToast(t('common.saved'));
    } catch (err) {
      const msg = getSafeUiErrorMessage(
        err,
        bi('সেটিংস সংরক্ষণ করা যায়নি।', 'Could not save settings.'),
        lang
      );
      setSettingsError(msg);
      showToast(msg, 'error');
    } finally {
      setSavingSettings(false);
    }
  };

  const handleOpenExtendModal = (poll: Poll) => {
    const baseMs = Math.max(Date.now() + 3600_000, (poll.deadlineAtMs || Date.now()) + 24 * 3600_000);
    const parts = msToDhakaDateTimeParts(baseMs);
    setExtendError(null);
    setExtendDate(parts.ymd);
    setExtendTime(parts.hhmm);
    setExtendTarget(poll);
  };

  const handleExtendSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedMess || !user || !extendTarget || extending) return;
    if (!isOnline) {
      setExtendError(t('common.offlineDisabled'));
      return;
    }
    const ms = dhakaDateTimeToMs(extendDate, extendTime);
    if (!ms || ms <= Date.now() + 60000) {
      setExtendError(bi('ভবিষ্যতের সঠিক সময় দিন।', 'Enter a valid future deadline.'));
      return;
    }
    setExtending(true);
    setExtendError(null);
    try {
      await extendPollDeadline({
        messId: selectedMess.id,
        poll: extendTarget,
        newDeadlineAtMs: ms,
        actorUid: user.uid,
        actorName: myName,
      });
      setExtendTarget(null);
      showToast(bi('ভোটের সময় বাড়ানো হয়েছে ✓', 'Poll deadline extended ✓'));
    } catch (err) {
      const msg = getSafeUiErrorMessage(
        err,
        bi('সময় বাড়ানো যায়নি।', 'Could not extend deadline.'),
        lang
      );
      setExtendError(msg);
      showToast(msg, 'error');
    } finally {
      setExtending(false);
    }
  };

  const handleCancelPollSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedMess || !user || !cancelTarget || cancelling) return;
    if (!isOnline) {
      setCancelError(t('common.offlineDisabled'));
      return;
    }
    if (cancelReason.trim().length < POLL_CONSTRAINTS.CANCEL_REASON_MIN) {
      setCancelError(
        bi('অন্তত ৩ অক্ষরে কারণ লিখুন।', 'Enter at least 3 characters.')
      );
      return;
    }
    setCancelling(true);
    setCancelError(null);
    try {
      await cancelPollWithReason({
        messId: selectedMess.id,
        poll: cancelTarget,
        reason: cancelReason,
        actorUid: user.uid,
        actorName: myName,
      });
      setCancelTarget(null);
      setCancelReason('');
      showToast(bi('ভোট বাতিল হয়েছে', 'Poll cancelled'));
    } catch (err) {
      const msg = getSafeUiErrorMessage(
        err,
        bi('বাতিল করা যায়নি।', 'Could not cancel poll.'),
        lang
      );
      setCancelError(msg);
      showToast(msg, 'error');
    } finally {
      setCancelling(false);
    }
  };

  const handleConfirmDeletePoll = async () => {
    if (!selectedMess || !user || !deleteTarget || deletingPoll) return;
    if (!isOnline) {
      setDeleteError(t('common.offlineDisabled'));
      return;
    }
    setDeletingPoll(true);
    setDeleteError(null);
    try {
      await deletePollBeforeVotes({
        messId: selectedMess.id,
        poll: deleteTarget,
        actorUid: user.uid,
        actorName: myName,
        isManager: isActiveManager,
      });
      setDeleteTarget(null);
      showToast(bi('ভোট মুছে ফেলা হয়েছে ✓', 'Poll deleted ✓'));
    } catch (err) {
      const msg = getSafeUiErrorMessage(
        err,
        bi('মুছে ফেলা যায়নি।', 'Could not delete poll.'),
        lang
      );
      setDeleteError(msg);
      showToast(msg, 'error');
    } finally {
      setDeletingPoll(false);
    }
  };

  const handleSharePollToChat = async (poll: Poll) => {
    if (!selectedMess || !user) return;
    if (!isOnline) {
      showToast(t('common.offlineDisabled'), 'error');
      return;
    }
    const label =
      poll.type === 'election'
        ? bi('ম্যানেজার নির্বাচন', 'Manager election')
        : bi('ভোট', 'Poll');
    const link = `/app/polls?mess=${selectedMess.id}&poll=${poll.id}`;
    const ok = await sendPollSystemMessageToChat({
      messId: selectedMess.id,
      senderId: user.uid,
      senderName: myName,
      text: `${label}: "${poll.question}" — ভোট দিতে দেখুন: ${link}`,
    });
    if (ok) {
      showToast(bi('মেস চ্যাটে পাঠানো হয়েছে ✓', 'Shared in Mess Chat ✓'));
    } else {
      showToast(
        bi('চ্যাটে পাঠানো যায়নি (চ্যাট বন্ধ থাকতে পারে)।', 'Could not share to chat.'),
        'error'
      );
    }
  };

  const handleRequestInactiveElection = async () => {
    if (!selectedMess || !user || requestingInactiveElection) return;
    if (!isOnline) {
      showToast(t('common.offlineDisabled'), 'error');
      return;
    }
    setRequestingInactiveElection(true);
    try {
      const res = await requestInactiveManagerElection({
        messId: selectedMess.id,
        messName: selectedMess.name,
        members,
        existingRequests: inactiveRequests,
        existingPolls: polls,
        actorUid: user.uid,
        actorName: myName,
      });
      showToast(
        res.electionCreated
          ? bi(
              '২টি অনুরোধ পূর্ণ হয়েছে — নতুন ম্যানেজার নির্বাচন চালু হয়েছে ✓',
              '2 requests reached — manager election started automatically ✓'
            )
          : bi(
              `নির্বাচন অনুরোধ জমা হয়েছে (${res.requestCount}/2) ✓`,
              `Election request submitted (${res.requestCount}/2) ✓`
            )
      );
    } catch (err) {
      showToast(
        getSafeUiErrorMessage(
          err,
          bi('অনুরোধ পাঠানো যায়নি।', 'Could not submit request.'),
          lang
        ),
        'error'
      );
    } finally {
      setRequestingInactiveElection(false);
    }
  };

  const handleElectionWinDecision = async (accept: boolean) => {
    if (!selectedMess || !user || !pendingElectionWinPoll || handoverBusy) return;
    if (!isOnline) {
      showToast(t('common.offlineDisabled'), 'error');
      return;
    }
    setHandoverBusy(true);
    try {
      const res = await respondToElectionWin({
        mess: selectedMess,
        poll: pendingElectionWinPoll,
        members,
        accept,
        declinedReason: accept ? undefined : declineReason,
        actorUid: user.uid,
        actorName: myName,
      });
      setShowDeclineBox(false);
      setDeclineReason('');
      await Promise.all([
        refreshMembers(selectedMess.id),
        refreshMesses(selectedMess.id),
      ]);
      if (res === 'completed') {
        showToast(bi('আপনি এখন নতুন মেস ম্যানেজার ✓', 'You are now the Mess Manager ✓'));
      } else if (res === 'scheduled') {
        showToast(bi('হস্তান্তর নির্ধারিত হয়েছে ✓', 'Manager handover scheduled ✓'));
      } else {
        showToast(bi('দায়িত্ব অস্বীকার করা হয়েছে', 'Manager offer declined'));
      }
    } catch (err) {
      showToast(
        getSafeUiErrorMessage(
          err,
          bi('সিদ্ধান্ত সংরক্ষণ করা যায়নি।', 'Could not submit response.'),
          lang
        ),
        'error'
      );
    } finally {
      setHandoverBusy(false);
    }
  };

  const handlePendingHandoverDecision = async (accept: boolean) => {
    if (!selectedMess || !user || !activeHandover || handoverBusy) return;
    if (!isOnline) {
      showToast(t('common.offlineDisabled'), 'error');
      return;
    }
    setHandoverBusy(true);
    try {
      const res = await respondToPendingHandover({
        mess: selectedMess,
        handover: activeHandover,
        members,
        accept,
        declinedReason: accept ? undefined : declineReason,
        actorUid: user.uid,
        actorName: myName,
      });
      setShowDeclineBox(false);
      setDeclineReason('');
      await Promise.all([
        refreshMembers(selectedMess.id),
        refreshMesses(selectedMess.id),
      ]);
      if (res === 'completed') {
        showToast(bi('আপনি এখন নতুন মেস ম্যানেজার ✓', 'You are now the Mess Manager ✓'));
      } else if (res === 'scheduled') {
        showToast(bi('হস্তান্তর নির্ধারিত হয়েছে ✓', 'Manager handover scheduled ✓'));
      } else {
        showToast(bi('দায়িত্ব অস্বীকার করা হয়েছে', 'Manager offer declined'));
      }
    } catch (err) {
      showToast(
        getSafeUiErrorMessage(
          err,
          bi('সিদ্ধান্ত সংরক্ষণ করা যায়নি।', 'Could not submit response.'),
          lang
        ),
        'error'
      );
    } finally {
      setHandoverBusy(false);
    }
  };

  const handleOfferRunnerUp = async () => {
    if (!selectedMess || !currentManager || !runnerUpMember || handoverBusy) return;
    if (!isOnline) {
      showToast(t('common.offlineDisabled'), 'error');
      return;
    }
    setHandoverBusy(true);
    try {
      await createDirectTransferOffer({
        messId: selectedMess.id,
        messName: selectedMess.name,
        fromMember: currentManager,
        toMember: runnerUpMember,
        effectiveFrom: declinedElectionPoll?.effectiveFrom ?? null,
        type: 'election_runnerup',
        pollId: declinedElectionPoll?.id ?? null,
      });
      showToast(
        bi(
          `${runnerUpMember.name}-কে ম্যানেজার হওয়ার আমন্ত্রণ পাঠানো হয়েছে ✓`,
          `Invitation sent to ${runnerUpMember.name} ✓`
        )
      );
    } catch (err) {
      showToast(
        getSafeUiErrorMessage(
          err,
          bi('অনুরোধ পাঠানো যায়নি।', 'Could not send invitation.'),
          lang
        ),
        'error'
      );
    } finally {
      setHandoverBusy(false);
    }
  };

  const handleCancelActiveHandover = async () => {
    if (!selectedMess || !user || handoverBusy) return;
    if (!isOnline) {
      showToast(t('common.offlineDisabled'), 'error');
      return;
    }
    setHandoverBusy(true);
    try {
      await cancelHandoverOffer({
        messId: selectedMess.id,
        actorUid: user.uid,
      });
      showToast(bi('হস্তান্তর অনুরোধ বাতিল হয়েছে', 'Handover cancelled'));
    } catch (err) {
      showToast(
        getSafeUiErrorMessage(
          err,
          bi('বাতিল করা যায়নি।', 'Could not cancel handover.'),
          lang
        ),
        'error'
      );
    } finally {
      setHandoverBusy(false);
    }
  };

  const handleDirectTransferSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedMess || !currentManager || submittingTransfer) return;
    if (!isOnline) {
      setTransferError(t('common.offlineDisabled'));
      return;
    }
    const target = eligibleVoters.find((m) => m.uid === transferTargetUid);
    if (!target) {
      setTransferError(bi('সক্রিয় অ্যাপ সদস্য নির্বাচন করুন।', 'Select an active app member.'));
      return;
    }
    let effectiveFrom: string | null = null;
    if (transferScheduleMode === 'next_month') {
      effectiveFrom = nextMessMonthStartYMD;
    } else if (transferScheduleMode === 'custom') {
      if (!isValidYMD(transferCustomDate) || transferCustomDate <= todayYMD) {
        setTransferError(bi('ভবিষ্যতের সঠিক তারিখ দিন।', 'Select a future effective date.'));
        return;
      }
      effectiveFrom = transferCustomDate;
    }

    setSubmittingTransfer(true);
    setTransferError(null);
    try {
      await createDirectTransferOffer({
        messId: selectedMess.id,
        messName: selectedMess.name,
        fromMember: currentManager,
        toMember: target,
        effectiveFrom,
        type: 'direct',
      });
      setTransferOpen(false);
      showToast(
        bi(
          `${target.name}-কে দায়িত্ব হস্তান্তরের অনুরোধ পাঠানো হয়েছে ✓`,
          `Transfer request sent to ${target.name} ✓`
        )
      );
    } catch (err) {
      const msg = getSafeUiErrorMessage(
        err,
        bi('অনুরোধ পাঠানো যায়নি।', 'Could not send request.'),
        lang
      );
      setTransferError(msg);
      showToast(msg, 'error');
    } finally {
      setSubmittingTransfer(false);
    }
  };

  if (
    !authReady ||
    messesLoading ||
    (Boolean(selectedMess) && (!membersReady || (membersLoading && members.length === 0)))
  ) {
    return (
      <div className="min-h-[calc(100dvh-var(--env-bar-height))] bg-[#F7F8F5] flex flex-col">
        <header className="lg:hidden sticky top-[var(--env-bar-height)] z-30 h-16 bg-white border-b border-[#E3E9E4] px-4 flex items-center">
          <div className="h-6 w-36 rounded-lg bg-[#EAF4EE] animate-pulse" />
        </header>
        <main className="max-w-[1280px] w-full mx-auto px-4 py-6 space-y-4">
          <div className="h-28 rounded-2xl bg-white border border-[#E3E9E4] animate-pulse" />
          <div className="h-44 rounded-2xl bg-white border border-[#E3E9E4] animate-pulse" />
        </main>
      </div>
    );
  }

  if (!user) {
    return <Navigate to="/login" state={{ from: location }} replace />;
  }

  if (!selectedMess) {
    return <Navigate to="/app" replace />;
  }

  const messQuery = '';
  const backTarget =
    (location.state as { backTo?: string } | null)?.backTo ||
    `/app/more${messQuery}`;

  const canCreateHere =
    !isLeft &&
    !isDeactivated &&
    canCreatePoll({ member: myMember, mess: selectedMess });

  const openPolls = polls.filter(
    (p) => getPollEffectiveStatus(p, nowMs) === 'open'
  );
  const draftPolls = polls.filter(
    (p) => getPollEffectiveStatus(p, nowMs) === 'draft' && (isActiveManager || p.createdBy === user.uid)
  );
  const archivePolls = polls.filter((p) => {
    const st = getPollEffectiveStatus(p, nowMs);
    return st === 'closed' || st === 'cancelled';
  });

  const nonManagerEligibleTargets = eligibleVoters.filter(
    (m) => m.uid && m.uid !== currentManager?.uid
  );

  const showWinnerOfferToMe = Boolean(
    !isLeft &&
      !isDeactivated &&
      ((pendingElectionWinPoll && pendingElectionWinPoll.winnerUid === user.uid) ||
        (activeHandover &&
          activeHandover.status === 'pending' &&
          activeHandover.toUid === user.uid))
  );

  const hasElectionAttention = Boolean(
    showWinnerOfferToMe ||
      inactivityStatus.inactive ||
      activeHandover?.status === 'pending' ||
      activeHandover?.status === 'scheduled' ||
      (isActiveManager && activeHandover?.status === 'declined')
  );

  const renderHandoverAndInactivityCards = () => (
    <div className="space-y-3">
      {/* Winner / Handover Acceptance Card */}
      {showWinnerOfferToMe && (
        <section className="rounded-2xl bg-[#EAF4EE] border border-[#0B5D3B]/35 shadow-soft p-5 space-y-3">
          <div className="flex items-start gap-3">
            <span className="w-10 h-10 rounded-xl bg-[#0B5D3B] text-white flex items-center justify-center shrink-0">
              <Award className="w-5 h-5" />
            </span>
            <div className="min-w-0 flex-1 space-y-1">
              <h2 className="text-base font-bold text-[#063D27]">
                {pendingElectionWinPoll
                  ? bi('অভিনন্দন! আপনি ম্যানেজার নির্বাচনে জয়ী হয়েছেন', 'Congratulations! You won the manager election')
                  : activeHandover?.type === 'election_runnerup'
                    ? bi('ম্যানেজার হওয়ার আমন্ত্রণ (দ্বিতীয় স্থান)', 'Manager invitation (Runner-up)')
                    : bi('ম্যানেজার দায়িত্ব হস্তান্তরের অনুরোধ', 'Manager handover request')}
              </h2>
              <p className="text-xs sm:text-sm text-[#14201A] leading-relaxed">
                {pendingElectionWinPoll
                  ? pendingElectionWinPoll.effectiveFrom
                    ? bi(
                        `গ্রহণ করলে ${formatDisplayDate(pendingElectionWinPoll.effectiveFrom, 'bn')} তারিখ থেকে আপনি মেস ম্যানেজার হবেন।`,
                        `If accepted, you will become Mess Manager starting ${formatDisplayDate(pendingElectionWinPoll.effectiveFrom, 'en')}.`
                      )
                    : bi(
                        'গ্রহণ করলে এখনই আপনি মেস ম্যানেজার হবেন। মেসের সব হিসাব ও তথ্য আগের মতোই থাকবে।',
                        'If accepted, you become Mess Manager immediately. All mess records and balances remain intact.'
                      )
                  : activeHandover?.effectiveFrom
                    ? bi(
                        `${activeHandover.fromName} আপনাকে ম্যানেজার দায়িত্ব দিতে চান (${formatDisplayDate(activeHandover.effectiveFrom, 'bn')} থেকে কার্যকর)।`,
                        `${activeHandover.fromName} wants to hand over the manager role (effective ${formatDisplayDate(activeHandover.effectiveFrom, 'en')}).`
                      )
                    : bi(
                        `${activeHandover?.fromName ?? ''} আপনাকে মেস ম্যানেজার দায়িত্ব দিতে চান।`,
                        `${activeHandover?.fromName ?? ''} wants to transfer the Mess Manager role to you.`
                      )}
              </p>
            </div>
          </div>

          {showDeclineBox && (
            <div className="space-y-2">
              <input
                type="text"
                maxLength={POLL_CONSTRAINTS.DECLINE_REASON_MAX}
                value={declineReason}
                onChange={(e) => setDeclineReason(e.target.value)}
                placeholder={bi('অস্বীকারের কারণ (ঐচ্ছিক)...', 'Reason for declining (optional)...')}
                className="w-full min-h-[44px] px-3.5 rounded-xl bg-white border border-[#E3E9E4] text-sm text-[#14201A] focus:outline-none focus:border-[#0B5D3B]"
              />
            </div>
          )}

          <div className="flex flex-col sm:flex-row gap-2.5">
            <button
              type="button"
              disabled={!isOnline || handoverBusy}
              onClick={() =>
                void (pendingElectionWinPoll
                  ? handleElectionWinDecision(true)
                  : handlePendingHandoverDecision(true))
              }
              className="flex-1 min-h-[48px] px-4 rounded-xl bg-[#0B5D3B] hover:bg-[#063D27] text-white font-bold text-sm sm:text-base inline-flex items-center justify-center gap-2 transition-colors disabled:opacity-50 cursor-pointer"
            >
              {handoverBusy ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <UserCheck className="w-4 h-4" />
              )}
              <span>{bi('দায়িত্ব গ্রহণ করুন', 'Accept manager role')}</span>
            </button>

            {!showDeclineBox ? (
              <button
                type="button"
                disabled={!isOnline || handoverBusy}
                onClick={() => setShowDeclineBox(true)}
                className="min-h-[48px] px-4 rounded-xl bg-white border border-[#DC2626]/35 text-[#DC2626] hover:bg-[#FEF2F2] font-bold text-sm sm:text-base cursor-pointer"
              >
                {bi('অস্বীকার করুন', 'Decline')}
              </button>
            ) : (
              <button
                type="button"
                disabled={!isOnline || handoverBusy}
                onClick={() =>
                  void (pendingElectionWinPoll
                    ? handleElectionWinDecision(false)
                    : handlePendingHandoverDecision(false))
                }
                className="min-h-[48px] px-4 rounded-xl bg-[#DC2626] hover:bg-[#B91C1C] text-white font-bold text-sm sm:text-base cursor-pointer"
              >
                {bi('অস্বীকার নিশ্চিত করুন', 'Confirm decline')}
              </button>
            )}
          </div>
        </section>
      )}

      {/* Manager View: Election Winner Declined -> Runner-Up or New Election */}
      {isActiveManager && activeHandover?.status === 'declined' && (
        <section className="rounded-2xl bg-[#FFFBEB] border border-[#D97706]/35 shadow-soft p-4 sm:p-5 space-y-3">
          <div className="flex items-start gap-2.5">
            <AlertTriangle className="w-5 h-5 text-[#D97706] shrink-0 mt-0.5" />
            <div className="min-w-0">
              <h2 className="text-sm sm:text-base font-bold text-[#92400E]">
                {bi(
                  `${activeHandover.toName} ম্যানেজার দায়িত্ব গ্রহণ করেননি`,
                  `${activeHandover.toName} declined the manager role`
                )}
              </h2>
              {activeHandover.declinedReason && (
                <p className="text-xs sm:text-sm text-[#92400E] mt-0.5">
                  {bi('কারণ:', 'Reason:')} {activeHandover.declinedReason}
                </p>
              )}
            </div>
          </div>

          <div className="flex flex-wrap gap-2">
            {runnerUpMember && (
              <button
                type="button"
                disabled={!isOnline || handoverBusy}
                onClick={() => void handleOfferRunnerUp()}
                className="min-h-[44px] px-4 rounded-xl bg-[#0B5D3B] hover:bg-[#063D27] text-white text-xs sm:text-sm font-bold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
              >
                <Award className="w-4 h-4" />
                <span>
                  {bi(
                    `দ্বিতীয় স্থানপ্রাপ্ত ${runnerUpMember.name}-কে প্রস্তাব দিন`,
                    `Offer to runner-up (${runnerUpMember.name})`
                  )}
                </span>
              </button>
            )}
            <button
              type="button"
              disabled={!isOnline}
              onClick={() =>
                openCreateModal(
                  POLL_TEMPLATES.find((tpl) => tpl.key === 'next_manager') ?? null
                )
              }
              className="min-h-[44px] px-4 rounded-xl bg-white border border-[#D97706]/40 text-[#92400E] text-xs sm:text-sm font-bold inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Vote className="w-4 h-4" />
              <span>{bi('নতুন নির্বাচন শুরু করুন', 'Start new election')}</span>
            </button>
          </div>
        </section>
      )}

      {/* Waiting on Pending Handover (for other members / manager) */}
      {activeHandover?.status === 'pending' && activeHandover.toUid !== user.uid && (
        <section className="rounded-2xl bg-[#FFFBEB] border border-[#D97706]/30 shadow-soft p-4 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <Clock className="w-5 h-5 text-[#D97706] shrink-0" />
            <div className="text-xs sm:text-sm font-semibold text-[#92400E]">
              {bi(
                `${activeHandover.toName}-এর ম্যানেজার দায়িত্ব গ্রহণের অপেক্ষায় আছে।`,
                `Waiting for ${activeHandover.toName} to accept the manager role.`
              )}
            </div>
          </div>
          {isActiveManager && (
            <button
              type="button"
              disabled={!isOnline || handoverBusy}
              onClick={() => void handleCancelActiveHandover()}
              className="min-h-[40px] px-3.5 rounded-xl bg-white border border-[#DC2626]/30 text-[#DC2626] text-xs font-bold cursor-pointer"
            >
              {t('common.cancel')}
            </button>
          )}
        </section>
      )}

      {/* Scheduled Future Handover Banner */}
      {activeHandover?.status === 'scheduled' && (
        <section className="rounded-2xl bg-[#EAF4EE] border border-[#0B5D3B]/30 shadow-soft p-4 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <Calendar className="w-5 h-5 text-[#0B5D3B] shrink-0" />
            <div className="text-xs sm:text-sm font-bold text-[#063D27]">
              {bi(
                `নির্ধারিত হস্তান্তর: ${activeHandover.toName} (${activeHandover.effectiveFrom ? formatDisplayDate(activeHandover.effectiveFrom, 'bn') : ''} থেকে ম্যানেজার হবেন)`,
                `Scheduled handover: ${activeHandover.toName} becomes manager on ${activeHandover.effectiveFrom ? formatDisplayDate(activeHandover.effectiveFrom, 'en') : ''}`
              )}
            </div>
          </div>
          {isActiveManager && (
            <button
              type="button"
              disabled={!isOnline || handoverBusy}
              onClick={() => void handleCancelActiveHandover()}
              className="min-h-[40px] px-3.5 rounded-xl bg-white border border-[#DC2626]/30 text-[#DC2626] text-xs font-bold cursor-pointer"
            >
              {bi('বাতিল করুন', 'Cancel')}
            </button>
          )}
        </section>
      )}

      {/* 30-Day Manager Inactivity Banner */}
      {inactivityStatus.inactive && !isLeft && !isDeactivated && (
        <section className="rounded-2xl bg-[#FFFBEB] border border-[#D97706]/35 shadow-soft p-4 sm:p-5 space-y-3">
          <div className="flex items-start gap-2.5">
            <AlertTriangle className="w-5 h-5 text-[#D97706] shrink-0 mt-0.5" />
            <div className="min-w-0 space-y-1">
              <h2 className="text-sm sm:text-base font-bold text-[#92400E]">
                {bi(
                  `ম্যানেজার ${inactivityStatus.daysInactive} দিন ধরে নিষ্ক্রিয়`,
                  `Manager inactive for ${inactivityStatus.daysInactive} days`
                )}
              </h2>
              <p className="text-xs sm:text-sm text-[#92400E]/90 leading-relaxed">
                {bi(
                  `সক্রিয় ২ জন সদস্য নির্বাচন অনুরোধ করলে স্বয়ংক্রিয়ভাবে ম্যানেজার নির্বাচন চালু হবে (${activeInactiveRequestsForCurrentMgr.length}/2)।`,
                  `When 2 active members request an election, a manager vote starts automatically (${activeInactiveRequestsForCurrentMgr.length}/2).`
                )}
              </p>
            </div>
          </div>

          {!isActiveManager &&
            myMember &&
            !myMember.isOffline &&
            myMember.status === 'active' &&
            eligibleVoters.length >= 2 && (
              <div>
                {myInactiveRequested ? (
                  <span className="inline-flex items-center gap-1.5 rounded-full bg-white border border-[#D97706]/30 px-3 py-1.5 text-xs font-bold text-[#92400E]">
                    <CheckCircle2 className="w-3.5 h-3.5 text-[#0B5D3B]" />
                    <span>
                      {bi(
                        `আপনি নির্বাচনের অনুরোধ করেছেন (${activeInactiveRequestsForCurrentMgr.length}/2)`,
                        `Election requested (${activeInactiveRequestsForCurrentMgr.length}/2)`
                      )}
                    </span>
                  </span>
                ) : (
                  <button
                    type="button"
                    disabled={!isOnline || requestingInactiveElection}
                    onClick={() => void handleRequestInactiveElection()}
                    className="min-h-[46px] px-4 rounded-xl bg-[#F97316] hover:bg-[#EA580C] text-white text-sm font-bold inline-flex items-center gap-2 transition-colors disabled:opacity-50 cursor-pointer"
                  >
                    {requestingInactiveElection ? (
                      <Loader2 className="w-4 h-4 animate-spin" />
                    ) : (
                      <Vote className="w-4 h-4" />
                    )}
                    <span>{bi('নির্বাচন অনুরোধ করুন', 'Request election')}</span>
                  </button>
                )}
              </div>
            )}
        </section>
      )}
    </div>
  );

  return (
    <div className="min-h-[calc(100dvh-var(--env-bar-height))] bg-[#F7F8F5] text-[#14201A] flex flex-col">
      {/* Sticky Header (Full bar on mobile; compact action bar only on desktop) */}
      <header className="sticky top-[var(--env-bar-height)] lg:static z-30 h-16 lg:h-auto bg-white lg:bg-transparent border-b lg:border-b-0 border-[#E3E9E4]">
        <div className="max-w-[1280px] mx-auto h-full px-4 sm:px-6 xl:px-8 lg:pt-5 lg:pb-1 flex items-center justify-between lg:justify-end gap-2">
          <div className="lg:hidden flex items-center gap-2 min-w-0">
            <button
              type="button"
              onClick={() => navigate(backTarget)}
              aria-label={t('common.back')}
              className="w-11 h-11 -ml-1.5 rounded-xl text-[#14201A] hover:bg-[#F7F8F5] flex items-center justify-center shrink-0 cursor-pointer"
            >
              <ArrowLeft className="w-5 h-5" />
            </button>
            <div className="min-w-0">
              <h1 className="text-lg font-bold text-[#14201A] truncate">
                {t('more.polls')}
              </h1>
              <p className="text-xs font-medium text-[#5B6B62] truncate">
                {selectedMess.name}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <span className="lg:hidden inline-flex">
              <NotificationBell />
            </span>
            {isActiveManager && (
              <button
                type="button"
                onClick={() => {
                  setSettingsError(null);
                  setMemberCreateInput(Boolean(selectedMess.pollMemberCreate));
                  setSettingsOpen(true);
                }}
                aria-label={bi('ভোট সেটিংস', 'Poll settings')}
                className="w-11 h-11 rounded-xl bg-white border border-[#E3E9E4] hover:bg-[#F7F8F5] text-[#14201A] flex items-center justify-center cursor-pointer"
              >
                <Settings className="w-5 h-5" />
              </button>
            )}
            {canCreateHere && (
              <button
                type="button"
                disabled={!isOnline}
                onClick={() => openCreateModal(null)}
                className="min-h-[44px] px-3.5 rounded-xl bg-[#0B5D3B] hover:bg-[#063D27] text-white text-sm font-bold inline-flex items-center gap-1.5 whitespace-nowrap transition-colors disabled:opacity-50 cursor-pointer"
              >
                <Plus className="w-4 h-4 shrink-0" />
                <span>{bi('নতুন ভোট', 'New poll')}</span>
              </button>
            )}
          </div>
        </div>
      </header>

      <OfflineBanner />

      <main className="flex-1 max-w-[1280px] w-full mx-auto px-4 sm:px-6 xl:px-8 py-5 pb-12 space-y-5">
        {isLeft && (
          <div className="rounded-2xl bg-[#FFFBEB] border border-[#D97706]/30 px-4 py-3 text-xs sm:text-sm font-semibold text-[#92400E]">
            {bi(
              'আপনি এই মেস ছেড়ে গেছেন — শুধু পূর্বের তথ্য দেখতে পারবেন।',
              'You left this mess — view-only mode.'
            )}
          </div>
        )}

        {/* Section Switcher */}
        <div
          role="tablist"
          aria-label={bi('ভোট ও নির্বাচন', 'Polls and election')}
          className="rounded-2xl bg-white border border-[#E3E9E4] shadow-soft p-1.5 grid grid-cols-2 gap-1.5"
        >
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'polls'}
            onClick={() => {
              setActiveTab('polls');
              const next = new URLSearchParams(searchParams);
              next.delete('tab');
              setSearchParams(next, { replace: true });
            }}
            className={`min-h-[46px] px-3 rounded-xl text-sm font-bold inline-flex items-center justify-center gap-2 transition-colors cursor-pointer ${
              activeTab === 'polls'
                ? 'bg-[#0B5D3B] text-white'
                : 'text-[#5B6B62] hover:bg-[#F7F8F5]'
            }`}
          >
            <BarChart3 className="w-4 h-4 shrink-0" />
            <span className="truncate">{bi('ভোটসমূহ', 'Polls')}</span>
            {openPolls.length > 0 && (
              <span
                className={`rounded-full px-2 py-0.5 text-[11px] font-bold tabular-nums ${
                  activeTab === 'polls'
                    ? 'bg-white/20 text-white'
                    : 'bg-[#EAF4EE] text-[#0B5D3B]'
                }`}
              >
                {openPolls.length}
              </span>
            )}
          </button>

          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'election'}
            onClick={() => {
              setActiveTab('election');
              const next = new URLSearchParams(searchParams);
              next.set('tab', 'election');
              setSearchParams(next, { replace: true });
            }}
            className={`min-h-[46px] px-3 rounded-xl text-sm font-bold inline-flex items-center justify-center gap-2 transition-colors cursor-pointer ${
              activeTab === 'election'
                ? 'bg-[#0B5D3B] text-white'
                : 'text-[#5B6B62] hover:bg-[#F7F8F5]'
            }`}
          >
            <Award className="w-4 h-4 shrink-0" />
            <span className="truncate">{bi('ম্যানেজার নির্বাচন', 'Manager & Handover')}</span>
            {hasElectionAttention && (
              <span className="w-2 h-2 rounded-full bg-[#F97316] shrink-0" />
            )}
          </button>
        </div>

        {/* Always show urgent handover / inactivity cards on Polls tab too */}
        {activeTab === 'polls' && renderHandoverAndInactivityCards()}

        {/* TAB 1: POLLS */}
        {activeTab === 'polls' && (
          <div className="space-y-5">
            {!pollsReady ? (
              <div className="space-y-3">
                <div className="h-44 rounded-2xl bg-white border border-[#E3E9E4] animate-pulse" />
                <div className="h-44 rounded-2xl bg-white border border-[#E3E9E4] animate-pulse" />
              </div>
            ) : polls.length === 0 ? (
              <section className="rounded-2xl bg-white border border-[#E3E9E4] shadow-soft p-8 text-center space-y-3">
                <span className="w-12 h-12 mx-auto rounded-2xl bg-[#EAF4EE] text-[#0B5D3B] flex items-center justify-center">
                  <Vote className="w-6 h-6" />
                </span>
                <h2 className="text-base font-bold text-[#14201A]">
                  {bi('এখনো কোনো ভোট তৈরি হয়নি', 'No polls yet')}
                </h2>
                <p className="text-xs sm:text-sm text-[#5B6B62] max-w-sm mx-auto leading-relaxed">
                  {canCreateHere
                    ? bi(
                        'বিশেষ খাবার, বাজার বাজেট, মিটিংয়ের সময় বা নতুন ম্যানেজার নির্বাচনে সবার মত নিতে ভোট শুরু করুন।',
                        'Start a poll for special meals, bazar budget, meeting time, or manager election.'
                      )
                    : bi(
                        'ম্যানেজার নতুন ভোট চালু করলে এখানে দেখতে ও ভোট দিতে পারবেন।',
                        'When your manager creates a poll, you can vote right here.'
                      )}
                </p>
                {canCreateHere && (
                  <div className="pt-2 flex flex-wrap items-center justify-center gap-2">
                    {POLL_TEMPLATES.filter(
                      (tpl) => tpl.type !== 'election' || isActiveManager
                    ).map((tpl) => (
                      <button
                        key={tpl.key}
                        type="button"
                        disabled={!isOnline}
                        onClick={() => openCreateModal(tpl)}
                        className="min-h-[42px] px-3.5 rounded-xl bg-[#F7F8F5] hover:bg-[#EAF4EE] border border-[#E3E9E4] text-xs sm:text-sm font-bold text-[#0B5D3B] transition-colors cursor-pointer"
                      >
                        {lang === 'en' ? tpl.titleEn : tpl.titleBn}
                      </button>
                    ))}
                  </div>
                )}
              </section>
            ) : (
              <>
                {openPolls.length > 0 && (
                  <section className="space-y-3">
                    <h2 className="text-xs font-bold text-[#5B6B62] uppercase tracking-wide px-1">
                      {bi(`চলমান ভোট (${openPolls.length})`, `Open polls (${openPolls.length})`)}
                    </h2>
                    {openPolls.map((poll) => (
                      <PollCard
                        key={poll.id}
                        poll={poll}
                        mess={selectedMess}
                        members={members}
                        eligibleVoters={eligibleVoters}
                        myMember={myMember}
                        myUid={user.uid}
                        myName={myName}
                        isActiveManager={isActiveManager}
                        isOnline={isOnline}
                        nowMs={nowMs}
                        highlighted={urlPollId === poll.id}
                        onExtendClick={handleOpenExtendModal}
                        onCancelClick={(p) => {
                          setCancelError(null);
                          setCancelReason('');
                          setCancelTarget(p);
                        }}
                        onDeleteClick={(p) => {
                          setDeleteError(null);
                          setDeleteTarget(p);
                        }}
                        onShareToChat={handleSharePollToChat}
                      />
                    ))}
                  </section>
                )}

                {draftPolls.length > 0 && (
                  <section className="space-y-3">
                    <h2 className="text-xs font-bold text-[#5B6B62] uppercase tracking-wide px-1">
                      {bi(`খসড়া (${draftPolls.length})`, `Drafts (${draftPolls.length})`)}
                    </h2>
                    {draftPolls.map((poll) => (
                      <PollCard
                        key={poll.id}
                        poll={poll}
                        mess={selectedMess}
                        members={members}
                        eligibleVoters={eligibleVoters}
                        myMember={myMember}
                        myUid={user.uid}
                        myName={myName}
                        isActiveManager={isActiveManager}
                        isOnline={isOnline}
                        nowMs={nowMs}
                        highlighted={urlPollId === poll.id}
                        onExtendClick={handleOpenExtendModal}
                        onCancelClick={(p) => {
                          setCancelError(null);
                          setCancelReason('');
                          setCancelTarget(p);
                        }}
                        onDeleteClick={(p) => {
                          setDeleteError(null);
                          setDeleteTarget(p);
                        }}
                        onShareToChat={handleSharePollToChat}
                      />
                    ))}
                  </section>
                )}

                {archivePolls.length > 0 && (
                  <section className="space-y-3">
                    <h2 className="text-xs font-bold text-[#5B6B62] uppercase tracking-wide px-1">
                      {bi(`পূর্বের ভোট (${archivePolls.length})`, `Past polls (${archivePolls.length})`)}
                    </h2>
                    {archivePolls.map((poll) => (
                      <PollCard
                        key={poll.id}
                        poll={poll}
                        mess={selectedMess}
                        members={members}
                        eligibleVoters={eligibleVoters}
                        myMember={myMember}
                        myUid={user.uid}
                        myName={myName}
                        isActiveManager={isActiveManager}
                        isOnline={isOnline}
                        nowMs={nowMs}
                        highlighted={urlPollId === poll.id}
                        onExtendClick={handleOpenExtendModal}
                        onCancelClick={(p) => {
                          setCancelError(null);
                          setCancelReason('');
                          setCancelTarget(p);
                        }}
                        onDeleteClick={(p) => {
                          setDeleteError(null);
                          setDeleteTarget(p);
                        }}
                        onShareToChat={handleSharePollToChat}
                        onApplySpecialMealClick={handleOpenSpecialMealApply}
                      />
                    ))}
                  </section>
                )}
              </>
            )}
          </div>
        )}

        {/* TAB 2: MANAGER ELECTION, HANDOVER & ROLE HISTORY */}
        {activeTab === 'election' && (
          <div className="space-y-5">
            {renderHandoverAndInactivityCards()}

            {/* Current Leadership Overview */}
            <section className="rounded-2xl bg-white border border-[#E3E9E4] shadow-soft p-5 space-y-4">
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-base font-bold text-[#14201A]">
                  {bi('বর্তমান দায়িত্বশীল', 'Current leadership')}
                </h2>
                <button
                  type="button"
                  onClick={() => navigate(`/app/members${messQuery}`)}
                  className="text-xs font-bold text-[#0B5D3B] hover:underline cursor-pointer"
                >
                  {bi('সদস্য তালিকা →', 'Members →')}
                </button>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="rounded-xl bg-[#F7F8F5] border border-[#E3E9E4] p-3.5">
                  <div className="text-xs font-semibold text-[#5B6B62]">
                    {t('role.manager')}
                  </div>
                  <div className="mt-1 text-base font-bold text-[#14201A] truncate">
                    {currentManager?.name ?? '—'}
                  </div>
                </div>

                <div className="rounded-xl bg-[#F7F8F5] border border-[#E3E9E4] p-3.5">
                  <div className="text-xs font-semibold text-[#5B6B62]">
                    {t('role.helper')}
                  </div>
                  <div className="mt-1 text-base font-bold text-[#14201A] truncate">
                    {currentHelper ? (
                      currentHelper.name
                    ) : (
                      <span className="text-sm font-medium text-[#5B6B62]">
                        {bi('নির্ধারিত নেই', 'None assigned')}
                      </span>
                    )}
                  </div>
                </div>
              </div>

              {isActiveManager && (
                <div className="pt-1 flex flex-col sm:flex-row gap-2.5">
                  <button
                    type="button"
                    disabled={!isOnline || eligibleVoters.length < 2}
                    onClick={() =>
                      openCreateModal(
                        POLL_TEMPLATES.find((tpl) => tpl.key === 'next_manager') ?? null
                      )
                    }
                    className="flex-1 min-h-[48px] px-4 rounded-xl bg-[#0B5D3B] hover:bg-[#063D27] text-white text-sm font-bold inline-flex items-center justify-center gap-2 disabled:opacity-50 cursor-pointer"
                  >
                    <Vote className="w-4 h-4" />
                    <span>{bi('ম্যানেজার নির্বাচন শুরু করুন', 'Start manager election')}</span>
                  </button>

                  <button
                    type="button"
                    disabled={!isOnline || nonManagerEligibleTargets.length === 0}
                    onClick={() => {
                      setTransferError(null);
                      setTransferTargetUid(nonManagerEligibleTargets[0]?.uid ?? '');
                      setTransferScheduleMode('immediate');
                      setTransferCustomDate(nextMessMonthStartYMD);
                      setTransferOpen(true);
                    }}
                    className="flex-1 min-h-[48px] px-4 rounded-xl bg-[#FFF7ED] hover:bg-[#FFEDD5] text-[#C2410C] border border-[#F97316]/30 text-sm font-bold inline-flex items-center justify-center gap-2 disabled:opacity-50 cursor-pointer"
                  >
                    <ArrowRightLeft className="w-4 h-4" />
                    <span>{bi('সরাসরি দায়িত্ব হস্তান্তর', 'Transfer manager role')}</span>
                  </button>
                </div>
              )}

              {isActiveManager && nonManagerEligibleTargets.length === 0 && (
                <p className="text-xs text-[#5B6B62]">
                  {bi(
                    'নির্বাচন বা সরাসরি হস্তান্তরের জন্য মেসে অন্তত ২ জন সক্রিয় অ্যাপ সদস্য থাকতে হবে (অফলাইন সদস্য ম্যানেজার হতে পারবেন না)।',
                    'At least 2 active app members are required for election or handover (offline members cannot become manager).'
                  )}
                </p>
              )}
            </section>

            {/* Role Change History */}
            <section className="rounded-2xl bg-white border border-[#E3E9E4] shadow-soft overflow-hidden">
              <div className="px-5 py-4 border-b border-[#E3E9E4] flex items-center gap-2">
                <History className="w-4 h-4 text-[#0B5D3B]" />
                <h2 className="text-base font-bold text-[#14201A]">
                  {bi('ম্যানেজার পরিবর্তনের ইতিহাস', 'Role handover history')}
                </h2>
              </div>

              {roleHistory.length === 0 ? (
                <div className="p-6 text-center text-xs sm:text-sm text-[#5B6B62]">
                  {bi(
                    'এখনো ম্যানেজার পরিবর্তনের কোনো রেকর্ড নেই।',
                    'No manager role changes recorded yet.'
                  )}
                </div>
              ) : (
                <div className="divide-y divide-[#E3E9E4]">
                  {roleHistory.map((entry) => (
                    <div key={entry.id} className="px-5 py-3.5 space-y-1">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="text-sm font-bold text-[#14201A]">
                          {entry.fromName} → {entry.toName}
                        </span>
                        <span className="rounded-full bg-[#EAF4EE] text-[#0B5D3B] px-2.5 py-0.5 text-[11px] font-bold">
                          {entry.reasonType === 'election'
                            ? bi('নির্বাচন', 'Election')
                            : entry.reasonType === 'inactivity_election'
                              ? bi('নিষ্ক্রিয়তা নির্বাচন', 'Inactivity election')
                              : bi('সরাসরি হস্তান্তর', 'Direct transfer')}
                        </span>
                      </div>
                      <div className="text-xs text-[#5B6B62] tabular-nums">
                        {formatTimestampDhakaDateTime(entry.changedAt, lang)}
                        {entry.effectiveFrom &&
                          ` · ${bi('কার্যকর:', 'Effective:')} ${formatDisplayDate(entry.effectiveFrom, lang)}`}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </section>
          </div>
        )}
      </main>

      {/* CREATE POLL MODAL */}
      {createOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="create-poll-title"
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-[#14201A]/45 backdrop-blur-[2px] p-0 sm:p-4"
          onClick={(e) => {
            if (e.target === e.currentTarget && !creatingPoll) setCreateOpen(false);
          }}
        >
          <div className="w-full sm:max-w-lg max-h-[90dvh] flex flex-col rounded-t-3xl sm:rounded-2xl bg-white border border-[#E3E9E4] shadow-soft overflow-hidden">
            <div className="px-5 py-4 border-b border-[#E3E9E4] flex items-center justify-between gap-2 shrink-0">
              <h2 id="create-poll-title" className="text-lg font-bold text-[#14201A]">
                {formType === 'election'
                  ? bi('নতুন ম্যানেজার নির্বাচন', 'New manager election')
                  : bi('নতুন ভোট তৈরি করুন', 'Create a new poll')}
              </h2>
              <button
                type="button"
                disabled={creatingPoll}
                onClick={() => setCreateOpen(false)}
                aria-label={t('common.close')}
                className="w-9 h-9 rounded-xl hover:bg-[#F7F8F5] text-[#5B6B62] flex items-center justify-center cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form
              onSubmit={handleCreatePollSubmit}
              noValidate
              className="flex-1 overflow-y-auto p-5 space-y-4"
            >
              {/* Template Chips */}
              <div className="space-y-1.5">
                <div className="text-xs font-bold text-[#5B6B62]">
                  {bi('দ্রুত টেমপ্লেট', 'Quick templates')}
                </div>
                <div className="flex flex-wrap gap-1.5">
                  <button
                    type="button"
                    onClick={() => handleApplyTemplateChip(null)}
                    className={`min-h-[36px] px-3 rounded-xl text-xs font-bold border transition-colors cursor-pointer ${
                      formTemplateKey === null
                        ? 'bg-[#0B5D3B] text-white border-[#0B5D3B]'
                        : 'bg-[#F7F8F5] text-[#14201A] border-[#E3E9E4]'
                    }`}
                  >
                    {bi('খালি ভোট', 'Custom')}
                  </button>
                  {POLL_TEMPLATES.filter(
                    (tpl) => tpl.type !== 'election' || isActiveManager
                  ).map((tpl) => (
                    <button
                      key={tpl.key}
                      type="button"
                      onClick={() => handleApplyTemplateChip(tpl)}
                      className={`min-h-[36px] px-3 rounded-xl text-xs font-bold border transition-colors cursor-pointer ${
                        formTemplateKey === tpl.key
                          ? 'bg-[#0B5D3B] text-white border-[#0B5D3B]'
                          : 'bg-[#F7F8F5] text-[#14201A] border-[#E3E9E4]'
                      }`}
                    >
                      {lang === 'en' ? tpl.titleEn : tpl.titleBn}
                    </button>
                  ))}
                </div>
              </div>

              {createError && (
                <div
                  role="alert"
                  className="rounded-xl bg-[#FEF2F2] border border-[#DC2626]/20 p-3 text-xs sm:text-sm text-[#DC2626] font-semibold flex items-start gap-2"
                >
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>{createError}</span>
                </div>
              )}

              {/* Question */}
              <div>
                <label
                  htmlFor="poll-question-input"
                  className="block text-sm font-bold text-[#14201A] mb-1.5"
                >
                  {bi('প্রশ্ন', 'Question')}
                </label>
                <input
                  id="poll-question-input"
                  type="text"
                  maxLength={POLL_CONSTRAINTS.QUESTION_MAX}
                  value={formQuestion}
                  onChange={(e) => setFormQuestion(e.target.value)}
                  placeholder={bi('যেমন: শুক্রবার কী রান্না হবে?', 'e.g. What should we cook on Friday?')}
                  disabled={creatingPoll}
                  className="w-full min-h-[48px] px-3.5 rounded-xl bg-white border border-[#E3E9E4] text-sm sm:text-base text-[#14201A] focus:outline-none focus:border-[#0B5D3B] focus:ring-2 focus:ring-[#0B5D3B]/15"
                />
              </div>

              {/* Options OR Election Candidates */}
              {formType === 'election' ? (
                <div className="space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="text-sm font-bold text-[#14201A]">
                      {bi('প্রার্থী বাছাই (২–৬ জন)', 'Select candidates (2–6)')}
                    </span>
                    <span className="text-xs font-semibold text-[#5B6B62] tabular-nums">
                      {formCandidateUids.length}/{POLL_CONSTRAINTS.MAX_OPTIONS}
                    </span>
                  </div>
                  {eligibleVoters.length < 2 ? (
                    <div className="rounded-xl bg-[#FFFBEB] border border-[#D97706]/30 p-3 text-xs font-semibold text-[#92400E]">
                      {bi(
                        'নির্বাচনের জন্য অন্তত ২ জন সক্রিয় অ্যাপ সদস্য প্রয়োজন।',
                        'At least 2 active app members are required for an election.'
                      )}
                    </div>
                  ) : (
                    <div className="space-y-1.5 max-h-48 overflow-y-auto pr-1">
                      {eligibleVoters.map((m) => {
                        const uid = m.uid as string;
                        const checked = formCandidateUids.includes(uid);
                        return (
                          <button
                            key={m.id}
                            type="button"
                            onClick={() => {
                              setFormCandidateUids((prev) =>
                                prev.includes(uid)
                                  ? prev.filter((id) => id !== uid)
                                  : prev.length >= POLL_CONSTRAINTS.MAX_OPTIONS
                                    ? prev
                                    : [...prev, uid]
                              );
                            }}
                            className={`w-full min-h-[44px] px-3.5 rounded-xl border flex items-center justify-between gap-2 text-left transition-colors cursor-pointer ${
                              checked
                                ? 'bg-[#EAF4EE] border-[#0B5D3B] text-[#063D27]'
                                : 'bg-[#F7F8F5] border-[#E3E9E4] text-[#14201A]'
                            }`}
                          >
                            <span className="text-sm font-bold truncate">{m.name}</span>
                            <span
                              className={`w-5 h-5 rounded-md border-2 flex items-center justify-center shrink-0 ${
                                checked
                                  ? 'bg-[#0B5D3B] border-[#0B5D3B] text-white'
                                  : 'bg-white border-[#CBD5CF]'
                              }`}
                            >
                              {checked && <Check className="w-3 h-3" strokeWidth={3} />}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>
              ) : (
                <div className="space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="text-sm font-bold text-[#14201A]">
                      {bi('অপশনসমূহ (২–৬টি)', 'Options (2–6)')}
                    </span>
                    {formOptions.length < POLL_CONSTRAINTS.MAX_OPTIONS && (
                      <button
                        type="button"
                        onClick={() => setFormOptions((prev) => [...prev, ''])}
                        className="text-xs font-bold text-[#0B5D3B] hover:underline cursor-pointer"
                      >
                        + {bi('অপশন যোগ', 'Add option')}
                      </button>
                    )}
                  </div>
                  {formOptions.map((opt, idx) => (
                    <div key={idx} className="flex items-center gap-2">
                      <input
                        type="text"
                        maxLength={POLL_CONSTRAINTS.OPTION_LABEL_MAX}
                        value={opt}
                        onChange={(e) =>
                          setFormOptions((prev) =>
                            prev.map((v, i) => (i === idx ? e.target.value : v))
                          )
                        }
                        placeholder={bi(`অপশন ${idx + 1}`, `Option ${idx + 1}`)}
                        disabled={creatingPoll}
                        className="flex-1 min-h-[46px] px-3.5 rounded-xl bg-white border border-[#E3E9E4] text-sm text-[#14201A] focus:outline-none focus:border-[#0B5D3B]"
                      />
                      {formOptions.length > POLL_CONSTRAINTS.MIN_OPTIONS && (
                        <button
                          type="button"
                          onClick={() =>
                            setFormOptions((prev) => prev.filter((_, i) => i !== idx))
                          }
                          aria-label={bi('সরান', 'Remove')}
                          className="w-10 h-10 rounded-xl hover:bg-[#FEF2F2] text-[#DC2626] flex items-center justify-center shrink-0 cursor-pointer"
                        >
                          <X className="w-4 h-4" />
                        </button>
                      )}
                    </div>
                  ))}
                </div>
              )}

              {/* Deadline */}
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label
                    htmlFor="poll-deadline-date"
                    className="block text-xs font-bold text-[#5B6B62] mb-1"
                  >
                    {bi('শেষ তারিখ', 'End date')}
                  </label>
                  <input
                    id="poll-deadline-date"
                    type="date"
                    min={todayYMD}
                    value={formDeadlineDate}
                    onChange={(e) => setFormDeadlineDate(e.target.value)}
                    disabled={creatingPoll}
                    className="w-full min-h-[46px] px-3 rounded-xl bg-white border border-[#E3E9E4] text-sm text-[#14201A] tabular-nums"
                  />
                </div>
                <div>
                  <label
                    htmlFor="poll-deadline-time"
                    className="block text-xs font-bold text-[#5B6B62] mb-1"
                  >
                    {bi('শেষ সময়', 'End time')}
                  </label>
                  <input
                    id="poll-deadline-time"
                    type="time"
                    value={formDeadlineTime}
                    onChange={(e) => setFormDeadlineTime(e.target.value)}
                    disabled={creatingPoll}
                    className="w-full min-h-[46px] px-3 rounded-xl bg-white border border-[#E3E9E4] text-sm text-[#14201A] tabular-nums"
                  />
                </div>
              </div>

              {/* Election Quorum & Effective Date */}
              {formType === 'election' && (
                <div className="rounded-xl bg-[#F7F8F5] border border-[#E3E9E4] p-3.5 space-y-3">
                  <div>
                    <label
                      htmlFor="poll-quorum-input"
                      className="block text-xs font-bold text-[#14201A] mb-1"
                    >
                      {bi(
                        `ন্যূনতম ভোট / কোরাম (সর্বোচ্চ ${Math.max(1, eligibleVoters.length)} জন)`,
                        `Minimum votes / quorum (max ${Math.max(1, eligibleVoters.length)})`
                      )}
                    </label>
                    <input
                      id="poll-quorum-input"
                      type="number"
                      min={1}
                      max={Math.max(1, eligibleVoters.length)}
                      value={formQuorum}
                      onChange={(e) =>
                        setFormQuorum(
                          Math.min(
                            Math.max(1, eligibleVoters.length),
                            Math.max(1, Number(e.target.value) || 1)
                          )
                        )
                      }
                      className="w-full min-h-[44px] px-3 rounded-xl bg-white border border-[#E3E9E4] text-sm font-bold text-[#14201A] tabular-nums"
                    />
                  </div>

                  <div>
                    <label
                      htmlFor="poll-effective-mode"
                      className="block text-xs font-bold text-[#14201A] mb-1"
                    >
                      {bi('নতুন ম্যানেজার দায়িত্ব নেবেন', 'Effective from')}
                    </label>
                    <select
                      id="poll-effective-mode"
                      value={formEffectiveMode}
                      onChange={(e) =>
                        setFormEffectiveMode(
                          e.target.value as 'immediate' | 'next_month' | 'custom'
                        )
                      }
                      className="w-full min-h-[44px] px-3 rounded-xl bg-white border border-[#E3E9E4] text-sm text-[#14201A]"
                    >
                      <option value="immediate">
                        {bi('গ্রহণ করার সাথে সাথে', 'Immediately upon acceptance')}
                      </option>
                      <option value="next_month">
                        {bi(
                          `পরের মেস মাসের শুরু (${formatDisplayDate(nextMessMonthStartYMD, 'bn')})`,
                          `Next mess month start (${formatDisplayDate(nextMessMonthStartYMD, 'en')})`
                        )}
                      </option>
                      <option value="custom">
                        {bi('নির্দিষ্ট তারিখ', 'Custom future date')}
                      </option>
                    </select>
                  </div>

                  {formEffectiveMode === 'custom' && (
                    <input
                      type="date"
                      min={addDaysYMD(todayYMD, 1)}
                      value={formEffectiveCustomDate}
                      onChange={(e) => setFormEffectiveCustomDate(e.target.value)}
                      className="w-full min-h-[44px] px-3 rounded-xl bg-white border border-[#E3E9E4] text-sm text-[#14201A] tabular-nums"
                    />
                  )}
                </div>
              )}

              {/* Privacy & Behavior Toggles */}
              <div className="space-y-2">
                {formType !== 'election' && (
                  <label className="rounded-xl bg-[#F7F8F5] border border-[#E3E9E4] px-3.5 py-2.5 flex items-center justify-between gap-3 cursor-pointer">
                    <span className="text-sm font-semibold text-[#14201A]">
                      {bi('একাধিক অপশন বাছাই করা যাবে', 'Allow multiple choices')}
                    </span>
                    <input
                      type="checkbox"
                      checked={formMulti}
                      onChange={(e) => setFormMulti(e.target.checked)}
                      className="w-5 h-5 accent-[#0B5D3B]"
                    />
                  </label>
                )}

                <label className="rounded-xl bg-[#F7F8F5] border border-[#E3E9E4] px-3.5 py-2.5 flex items-center justify-between gap-3 cursor-pointer">
                  <span className="text-sm font-semibold text-[#14201A]">
                    {bi('গোপন ভোট (কে কাকে দিল দেখা যাবে না)', 'Secret ballot (hide voter choices)')}
                  </span>
                  <input
                    type="checkbox"
                    checked={formSecret}
                    onChange={(e) => setFormSecret(e.target.checked)}
                    className="w-5 h-5 accent-[#0B5D3B]"
                  />
                </label>

                <label className="rounded-xl bg-[#F7F8F5] border border-[#E3E9E4] px-3.5 py-2.5 flex items-center justify-between gap-3 cursor-pointer">
                  <span className="text-sm font-semibold text-[#14201A]">
                    {bi('ভোট শেষ হওয়ার আগ পর্যন্ত মত বদলানো যাবে', 'Allow changing vote before deadline')}
                  </span>
                  <input
                    type="checkbox"
                    checked={formAllowChange}
                    onChange={(e) => setFormAllowChange(e.target.checked)}
                    className="w-5 h-5 accent-[#0B5D3B]"
                  />
                </label>

                <div className="rounded-xl bg-[#F7F8F5] border border-[#E3E9E4] px-3.5 py-2.5 flex items-center justify-between gap-3">
                  <span className="text-sm font-semibold text-[#14201A]">
                    {bi('ফলাফল কখন দেখাবে', 'Result visibility')}
                  </span>
                  <select
                    value={formVisibility}
                    onChange={(e) =>
                      setFormVisibility(e.target.value as PollVisibility)
                    }
                    className="min-h-[38px] px-2.5 rounded-lg bg-white border border-[#E3E9E4] text-xs font-bold text-[#14201A]"
                  >
                    <option value="live">{bi('সাথে সাথে (Live)', 'Live')}</option>
                    <option value="after_close">{bi('শেষ হলে', 'After close')}</option>
                  </select>
                </div>

                {isActiveManager && (
                  <label className="rounded-xl bg-[#F7F8F5] border border-[#E3E9E4] px-3.5 py-2.5 flex items-center justify-between gap-3 cursor-pointer">
                    <span className="text-sm font-semibold text-[#14201A]">
                      {bi('এখন খসড়া (Draft) হিসেবে রাখুন', 'Save as draft for now')}
                    </span>
                    <input
                      type="checkbox"
                      checked={formSaveDraft}
                      onChange={(e) => setFormSaveDraft(e.target.checked)}
                      className="w-5 h-5 accent-[#0B5D3B]"
                    />
                  </label>
                )}
              </div>

              <div className="flex flex-col sm:flex-row gap-2.5 pt-1">
                <button
                  type="submit"
                  disabled={creatingPoll || !isOnline}
                  className="flex-1 min-h-[48px] px-4 rounded-xl bg-[#0B5D3B] hover:bg-[#063D27] text-white font-bold text-base inline-flex items-center justify-center gap-2 disabled:opacity-55 cursor-pointer"
                >
                  {creatingPoll && <Loader2 className="w-4 h-4 animate-spin" />}
                  <span>
                    {creatingPoll
                      ? formSaveDraft && isActiveManager
                        ? bi('সংরক্ষণ হচ্ছে...', 'Saving...')
                        : bi('চালু হচ্ছে...', 'Starting...')
                      : formSaveDraft && isActiveManager
                        ? bi('খসড়া সংরক্ষণ', 'Save draft')
                        : bi('ভোট চালু করুন', 'Start poll')}
                  </span>
                </button>
                <button
                  type="button"
                  disabled={creatingPoll}
                  onClick={() => setCreateOpen(false)}
                  className="flex-1 min-h-[48px] px-4 rounded-xl border border-[#E3E9E4] hover:bg-[#F7F8F5] text-[#14201A] font-semibold text-base cursor-pointer"
                >
                  {t('common.cancel')}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* POLL SETTINGS MODAL */}
      {settingsOpen && isActiveManager && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-[#14201A]/45 backdrop-blur-[2px] p-0 sm:p-4"
          onClick={(e) => {
            if (e.target === e.currentTarget && !savingSettings) setSettingsOpen(false);
          }}
        >
          <form
            onSubmit={handleSavePollSettings}
            className="w-full sm:max-w-md rounded-t-3xl sm:rounded-2xl bg-white border border-[#E3E9E4] shadow-soft p-5 sm:p-6 space-y-4"
          >
            <div className="flex items-center justify-between pb-3 border-b border-[#E3E9E4]">
              <h2 className="text-lg font-bold text-[#14201A]">
                {bi('ভোট সেটিংস', 'Poll settings')}
              </h2>
              <button
                type="button"
                disabled={savingSettings}
                onClick={() => setSettingsOpen(false)}
                aria-label={t('common.close')}
                className="w-9 h-9 rounded-xl hover:bg-[#F7F8F5] text-[#5B6B62] flex items-center justify-center cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {settingsError && (
              <div
                role="alert"
                className="rounded-xl bg-[#FEF2F2] border border-[#DC2626]/20 p-3 text-xs sm:text-sm text-[#DC2626] font-semibold flex items-start gap-2"
              >
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                <span>{settingsError}</span>
              </div>
            )}

            <div className="rounded-xl bg-[#F7F8F5] border border-[#E3E9E4] px-4 py-3 flex items-center justify-between gap-3">
              <div>
                <div className="text-sm font-bold text-[#14201A]">
                  {bi('সদস্যরা সাধারণ ভোট তৈরি করতে পারবেন', 'Members can create general polls')}
                </div>
                <div className="text-xs text-[#5B6B62]">
                  {bi(
                    'বন্ধ থাকলে শুধু ম্যানেজার ভোট তৈরি করতে পারবেন',
                    'When off, only managers can create polls'
                  )}
                </div>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={memberCreateInput}
                disabled={savingSettings}
                onClick={() => setMemberCreateInput((v) => !v)}
                className={`relative w-12 h-7 rounded-full transition-colors shrink-0 cursor-pointer ${
                  memberCreateInput ? 'bg-[#0B5D3B]' : 'bg-[#CBD5CF]'
                }`}
              >
                <span
                  className={`absolute top-0.5 left-0.5 w-6 h-6 rounded-full bg-white shadow-sm transition-transform ${
                    memberCreateInput ? 'translate-x-5' : 'translate-x-0'
                  }`}
                />
              </button>
            </div>

            <div className="flex gap-2.5">
              <button
                type="submit"
                disabled={savingSettings || !isOnline}
                className="flex-1 min-h-[48px] rounded-xl bg-[#0B5D3B] hover:bg-[#063D27] text-white font-bold text-base inline-flex items-center justify-center gap-2 disabled:opacity-55 cursor-pointer"
              >
                {savingSettings && <Loader2 className="w-4 h-4 animate-spin" />}
                <span>
                  {savingSettings
                    ? bi('সংরক্ষণ হচ্ছে...', 'Saving...')
                    : t('common.save')}
                </span>
              </button>
              <button
                type="button"
                disabled={savingSettings}
                onClick={() => setSettingsOpen(false)}
                className="flex-1 min-h-[48px] rounded-xl border border-[#E3E9E4] text-[#14201A] font-semibold text-base cursor-pointer"
              >
                {t('common.cancel')}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* EXTEND DEADLINE MODAL */}
      {extendTarget && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-[#14201A]/45 backdrop-blur-[2px] p-0 sm:p-4"
          onClick={(e) => {
            if (e.target === e.currentTarget && !extending) setExtendTarget(null);
          }}
        >
          <form
            onSubmit={handleExtendSubmit}
            noValidate
            className="w-full sm:max-w-sm rounded-t-3xl sm:rounded-2xl bg-white border border-[#E3E9E4] shadow-soft p-6 space-y-4"
          >
            <h2 className="text-lg font-bold text-[#14201A]">
              {bi('ভোটের সময় বাড়ান', 'Extend poll deadline')}
            </h2>
            {extendError && (
              <div
                role="alert"
                className="rounded-xl bg-[#FEF2F2] border border-[#DC2626]/20 p-3 text-xs sm:text-sm text-[#DC2626] font-semibold flex items-start gap-2"
              >
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                <span>{extendError}</span>
              </div>
            )}
            <div className="grid grid-cols-2 gap-3">
              <input
                type="date"
                min={todayYMD}
                disabled={extending}
                value={extendDate}
                onChange={(e) => {
                  setExtendError(null);
                  setExtendDate(e.target.value);
                }}
                className="w-full min-h-[46px] px-3 rounded-xl bg-white border border-[#E3E9E4] text-sm tabular-nums"
              />
              <input
                type="time"
                disabled={extending}
                value={extendTime}
                onChange={(e) => {
                  setExtendError(null);
                  setExtendTime(e.target.value);
                }}
                className="w-full min-h-[46px] px-3 rounded-xl bg-white border border-[#E3E9E4] text-sm tabular-nums"
              />
            </div>
            <div className="flex gap-2.5">
              <button
                type="submit"
                disabled={extending || !isOnline}
                className="flex-1 min-h-[48px] rounded-xl bg-[#0B5D3B] text-white font-bold text-sm inline-flex items-center justify-center gap-2 disabled:opacity-60 cursor-pointer"
              >
                {extending && <Loader2 className="w-4 h-4 animate-spin" />}
                <span>
                  {extending
                    ? bi('সংরক্ষণ হচ্ছে...', 'Saving...')
                    : t('common.save')}
                </span>
              </button>
              <button
                type="button"
                disabled={extending}
                onClick={() => setExtendTarget(null)}
                className="flex-1 min-h-[48px] rounded-xl border border-[#E3E9E4] text-[#14201A] font-semibold text-sm cursor-pointer"
              >
                {t('common.cancel')}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* CANCEL POLL WITH REASON MODAL */}
      {cancelTarget && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-[#14201A]/45 backdrop-blur-[2px] p-0 sm:p-4"
          onClick={(e) => {
            if (e.target === e.currentTarget && !cancelling) setCancelTarget(null);
          }}
        >
          <form
            onSubmit={handleCancelPollSubmit}
            noValidate
            className="w-full sm:max-w-sm rounded-t-3xl sm:rounded-2xl bg-white border border-[#E3E9E4] shadow-soft p-6 space-y-4"
          >
            <h2 className="text-lg font-bold text-[#14201A]">
              {bi('কারণসহ ভোট বাতিল করুন', 'Cancel poll with reason')}
            </h2>
            {cancelError && (
              <div
                role="alert"
                className="rounded-xl bg-[#FEF2F2] border border-[#DC2626]/20 p-3 text-xs sm:text-sm text-[#DC2626] font-semibold flex items-start gap-2"
              >
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                <span>{cancelError}</span>
              </div>
            )}
            <input
              type="text"
              required
              minLength={POLL_CONSTRAINTS.CANCEL_REASON_MIN}
              maxLength={POLL_CONSTRAINTS.CANCEL_REASON_MAX}
              disabled={cancelling}
              value={cancelReason}
              onChange={(e) => {
                setCancelError(null);
                setCancelReason(e.target.value);
              }}
              placeholder={bi('বাতিলের কারণ লিখুন...', 'Reason for cancellation...')}
              className="w-full min-h-[48px] px-3.5 rounded-xl bg-white border border-[#E3E9E4] text-sm text-[#14201A]"
            />
            <div className="flex gap-2.5">
              <button
                type="submit"
                disabled={cancelling || !isOnline}
                className="flex-1 min-h-[48px] rounded-xl bg-[#DC2626] text-white font-bold text-sm inline-flex items-center justify-center gap-2 disabled:opacity-60 cursor-pointer"
              >
                {cancelling && <Loader2 className="w-4 h-4 animate-spin" />}
                <span>
                  {cancelling
                    ? bi('বাতিল হচ্ছে...', 'Cancelling...')
                    : bi('বাতিল করুন', 'Cancel poll')}
                </span>
              </button>
              <button
                type="button"
                disabled={cancelling}
                onClick={() => setCancelTarget(null)}
                className="flex-1 min-h-[48px] rounded-xl border border-[#E3E9E4] text-[#14201A] font-semibold text-sm cursor-pointer"
              >
                {t('common.close')}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* DELETE ZERO-VOTE POLL MODAL */}
      {deleteTarget && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-[#14201A]/45 backdrop-blur-[2px] p-0 sm:p-4"
          onClick={(e) => {
            if (e.target === e.currentTarget && !deletingPoll) setDeleteTarget(null);
          }}
        >
          <div className="w-full sm:max-w-sm rounded-t-3xl sm:rounded-2xl bg-white border border-[#E3E9E4] shadow-soft p-6 space-y-4">
            <h2 className="text-lg font-bold text-[#14201A]">
              {bi('ভোটটি মুছে ফেলবেন?', 'Delete this poll?')}
            </h2>
            {deleteError && (
              <div
                role="alert"
                className="rounded-xl bg-[#FEF2F2] border border-[#DC2626]/20 p-3 text-xs sm:text-sm text-[#DC2626] font-semibold flex items-start gap-2"
              >
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                <span>{deleteError}</span>
              </div>
            )}
            <p className="text-sm text-[#5B6B62]">
              {bi(
                'এখনো কোনো ভোট পড়েনি, তাই পোলটি সম্পূর্ণ মুছে ফেলা যাবে।',
                'No votes have been cast yet, so this poll can be deleted.'
              )}
            </p>
            <div className="flex gap-2.5">
              <button
                type="button"
                disabled={deletingPoll || !isOnline}
                onClick={() => void handleConfirmDeletePoll()}
                className="flex-1 min-h-[48px] rounded-xl bg-[#DC2626] text-white font-bold text-sm inline-flex items-center justify-center gap-2 disabled:opacity-60 cursor-pointer"
              >
                {deletingPoll && <Loader2 className="w-4 h-4 animate-spin" />}
                <span>
                  {deletingPoll
                    ? bi('মুছে ফেলা হচ্ছে...', 'Deleting...')
                    : bi('মুছে ফেলুন', 'Delete')}
                </span>
              </button>
              <button
                type="button"
                disabled={deletingPoll}
                onClick={() => setDeleteTarget(null)}
                className="flex-1 min-h-[48px] rounded-xl border border-[#E3E9E4] text-[#14201A] font-semibold text-sm cursor-pointer"
              >
                {t('common.cancel')}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* DIRECT MANAGER TRANSFER MODAL */}
      {transferOpen && isActiveManager && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-[#14201A]/45 backdrop-blur-[2px] p-0 sm:p-4"
          onClick={(e) => {
            if (e.target === e.currentTarget && !submittingTransfer) setTransferOpen(false);
          }}
        >
          <form
            onSubmit={handleDirectTransferSubmit}
            noValidate
            className="w-full sm:max-w-md rounded-t-3xl sm:rounded-2xl bg-white border border-[#E3E9E4] shadow-soft p-5 sm:p-6 space-y-4"
          >
            <div className="flex items-center justify-between pb-3 border-b border-[#E3E9E4]">
              <h2 className="text-lg font-bold text-[#14201A]">
                {bi('ম্যানেজার দায়িত্ব হস্তান্তর', 'Transfer manager role')}
              </h2>
              <button
                type="button"
                disabled={submittingTransfer}
                onClick={() => setTransferOpen(false)}
                aria-label={t('common.close')}
                className="w-9 h-9 rounded-xl hover:bg-[#F7F8F5] text-[#5B6B62] flex items-center justify-center cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {transferError && (
              <div
                role="alert"
                className="rounded-xl bg-[#FEF2F2] border border-[#DC2626]/20 p-3 text-xs sm:text-sm text-[#DC2626] font-semibold flex items-start gap-2"
              >
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                <span>{transferError}</span>
              </div>
            )}

            <div>
              <label
                htmlFor="transfer-member-select"
                className="block text-sm font-bold text-[#14201A] mb-1.5"
              >
                {bi('নতুন ম্যানেজার নির্বাচন করুন', 'Select new manager')}
              </label>
              <select
                id="transfer-member-select"
                disabled={submittingTransfer}
                value={transferTargetUid}
                onChange={(e) => {
                  setTransferError(null);
                  setTransferTargetUid(e.target.value);
                }}
                className="w-full min-h-[48px] px-3.5 rounded-xl bg-white border border-[#E3E9E4] text-sm font-semibold text-[#14201A]"
              >
                {nonManagerEligibleTargets.map((m) => (
                  <option key={m.id} value={m.uid as string}>
                    {m.name}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label
                htmlFor="transfer-effective-select"
                className="block text-sm font-bold text-[#14201A] mb-1.5"
              >
                {bi('কখন থেকে কার্যকর হবে', 'Effective from')}
              </label>
              <select
                id="transfer-effective-select"
                disabled={submittingTransfer}
                value={transferScheduleMode}
                onChange={(e) => {
                  setTransferError(null);
                  setTransferScheduleMode(
                    e.target.value as 'immediate' | 'next_month' | 'custom'
                  );
                }}
                className="w-full min-h-[48px] px-3.5 rounded-xl bg-white border border-[#E3E9E4] text-sm text-[#14201A]"
              >
                <option value="immediate">
                  {bi('গ্রহণ করার সাথে সাথে', 'Immediately upon acceptance')}
                </option>
                <option value="next_month">
                  {bi(
                    `পরের মেস মাসের শুরু (${formatDisplayDate(nextMessMonthStartYMD, 'bn')})`,
                    `Next mess month start (${formatDisplayDate(nextMessMonthStartYMD, 'en')})`
                  )}
                </option>
                <option value="custom">
                  {bi('নির্দিষ্ট তারিখ', 'Custom future date')}
                </option>
              </select>
            </div>

            {transferScheduleMode === 'custom' && (
              <input
                type="date"
                min={addDaysYMD(todayYMD, 1)}
                disabled={submittingTransfer}
                value={transferCustomDate}
                onChange={(e) => {
                  setTransferError(null);
                  setTransferCustomDate(e.target.value);
                }}
                className="w-full min-h-[48px] px-3.5 rounded-xl bg-white border border-[#E3E9E4] text-sm text-[#14201A] tabular-nums"
              />
            )}

            <p className="text-xs text-[#5B6B62] leading-relaxed">
              {bi(
                'সদস্য অনুরোধ গ্রহণ করলে আপনি সাধারণ সদস্য হয়ে যাবেন এবং সব মেস তথ্য অপরিবর্তিত থাকবে।',
                'Once accepted, you will become a regular member and all mess history/balances stay intact.'
              )}
            </p>

            <div className="flex gap-2.5 pt-1">
              <button
                type="submit"
                disabled={submittingTransfer || !isOnline || !transferTargetUid}
                className="flex-1 min-h-[48px] rounded-xl bg-[#0B5D3B] hover:bg-[#063D27] text-white font-bold text-sm inline-flex items-center justify-center gap-2 disabled:opacity-60 cursor-pointer"
              >
                {submittingTransfer && <Loader2 className="w-4 h-4 animate-spin" />}
                <span>
                  {submittingTransfer
                    ? bi('পাঠানো হচ্ছে...', 'Sending...')
                    : bi('অনুরোধ পাঠান', 'Send offer')}
                </span>
              </button>
              <button
                type="button"
                disabled={submittingTransfer}
                onClick={() => setTransferOpen(false)}
                className="flex-1 min-h-[48px] rounded-xl border border-[#E3E9E4] text-[#14201A] font-semibold text-sm cursor-pointer"
              >
                {t('common.cancel')}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Apply Winning Special Meal Poll to Menu Modal */}
      {specialMealTarget && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 bg-black/45 flex items-end sm:items-center justify-center p-0 sm:p-4"
          onClick={(e) => {
            if (e.target === e.currentTarget && !savingSpecialMeal) {
              setSpecialMealTarget(null);
            }
          }}
        >
          <form
            onSubmit={handleSaveSpecialMealToMenu}
            noValidate
            className="w-full sm:max-w-md rounded-t-3xl sm:rounded-2xl bg-white border border-[#E3E9E4] shadow-xl p-5 space-y-4"
          >
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-base sm:text-lg font-bold text-[#14201A]">
                {bi('বিশেষ খাবার মেনুতে যোগ করুন', 'Add special meal to menu')}
              </h3>
              <button
                type="button"
                disabled={savingSpecialMeal}
                onClick={() => setSpecialMealTarget(null)}
                aria-label={t('common.close')}
                className="w-10 h-10 rounded-xl hover:bg-[#F7F8F5] flex items-center justify-center text-[#5B6B62] cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {specialMealError && (
              <div
                role="alert"
                className="rounded-xl bg-[#FEF2F2] border border-[#DC2626]/20 p-3 text-xs sm:text-sm text-[#DC2626] font-semibold flex items-start gap-2"
              >
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                <span>{specialMealError}</span>
              </div>
            )}

            <div className="rounded-xl bg-[#FFF7ED] border border-[#F97316]/30 px-3.5 py-2.5 text-sm font-bold text-[#14201A]">
              {specialMealTarget.dish}
            </div>

            <div>
              <label
                htmlFor="special-meal-date"
                className="block text-sm font-semibold text-[#14201A] mb-1.5"
              >
                {bi('তারিখ', 'Date')}
              </label>
              <input
                id="special-meal-date"
                type="date"
                required
                disabled={savingSpecialMeal}
                value={specialMealDate}
                onChange={(e) => {
                  setSpecialMealError(null);
                  setSpecialMealDate(e.target.value);
                }}
                className="w-full min-h-[48px] px-3.5 rounded-xl bg-white border border-[#E3E9E4] text-sm text-[#14201A]"
              />
            </div>

            <div>
              <span className="block text-sm font-semibold text-[#14201A] mb-1.5">
                {bi('কোন বেলার খাবার', 'Meal slot')}
              </span>
              <div className="grid grid-cols-3 gap-2">
                {(selectedMess.mealSettings.breakfastEnabled
                  ? (['breakfast', 'lunch', 'dinner'] as MealSlot[])
                  : (['lunch', 'dinner'] as MealSlot[])
                ).map((slot) => (
                  <button
                    key={slot}
                    type="button"
                    disabled={savingSpecialMeal}
                    onClick={() => setSpecialMealSlot(slot)}
                    className={`min-h-[44px] rounded-xl border text-xs sm:text-sm font-bold cursor-pointer ${
                      specialMealSlot === slot
                        ? 'bg-[#0B5D3B] border-[#0B5D3B] text-white'
                        : 'bg-[#F7F8F5] border-[#E3E9E4] text-[#14201A]'
                    }`}
                  >
                    {lang === 'en'
                      ? MEAL_SLOT_LABELS[slot].en
                      : MEAL_SLOT_LABELS[slot].bn}
                  </button>
                ))}
              </div>
            </div>

            <label className="flex items-center gap-2.5 text-sm text-[#14201A] cursor-pointer min-h-[40px]">
              <input
                type="checkbox"
                checked={specialMealNotify}
                disabled={savingSpecialMeal}
                onChange={(e) => setSpecialMealNotify(e.target.checked)}
                className="w-4 h-4 accent-[#F97316] rounded"
              />
              <span>
                {bi(
                  'সব সদস্যকে নোটিফিকেশন পাঠান',
                  'Notify all mess members'
                )}
              </span>
            </label>

            <div className="flex gap-2.5 pt-1">
              <button
                type="submit"
                disabled={savingSpecialMeal || !isOnline}
                className="flex-1 min-h-[48px] rounded-xl bg-[#0B5D3B] hover:bg-[#063D27] text-white font-bold text-sm inline-flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
              >
                {savingSpecialMeal && <Loader2 className="w-4 h-4 animate-spin" />}
                <span>
                  {savingSpecialMeal
                    ? bi('যোগ হচ্ছে...', 'Saving...')
                    : bi('মেনুতে যোগ করুন', 'Add to menu')}
                </span>
              </button>
              <button
                type="button"
                disabled={savingSpecialMeal}
                onClick={() => setSpecialMealTarget(null)}
                className="flex-1 min-h-[48px] rounded-xl border border-[#E3E9E4] text-[#14201A] font-semibold text-sm cursor-pointer"
              >
                {t('common.cancel')}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
