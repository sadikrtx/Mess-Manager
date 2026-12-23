import React, {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { Navigate, useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import {
  collection,
  doc,
  type QueryDocumentSnapshot,
} from 'firebase/firestore';
import {
  AlertCircle,
  ArrowDown,
  ArrowLeft,
  AtSign,
  Bell,
  Calculator,
  Check,
  CheckCheck,
  ChevronDown,
  ChevronUp,
  Clock,
  Copy,
  Eye,
  ImageOff,
  Loader2,
  Lock,
  MessageCircle,
  MoreHorizontal,
  Pencil,
  Pin,
  PinOff,
  Reply,
  RotateCcw,
  Send,
  Settings,
  ShieldAlert,
  ShoppingBasket,
  Trash2,
  UtensilsCrossed,
  X,
} from 'lucide-react';
import { NotificationBell } from '../components/NotificationCentre';
import { OfflineBanner } from '../components/OfflineBanner';
import { useAuth } from '../contexts/AuthContext';
import { useMess } from '../contexts/MessContext';
import { useOfflineSync } from '../contexts/OfflineSyncContext';
import { usePreferences } from '../contexts/PreferencesContext';
import { useToast } from '../contexts/ToastContext';
import {
  buildReplySnippet,
  canDeleteChatMessage,
  canEditChatMessage,
  canSendChatMessage,
  CHAT_CONSTRAINTS,
  computeChatUnreadSummary,
  computeMessageSeenStats,
  extractMentionedUids,
  formatChatDayLabel,
  formatChatMessageTime,
  getActiveChatAppMembersCount,
  getActivePinnedMessages,
  getChatMessageDhakaYMD,
  getMentionableMembers,
  mergeChatMessagesAsc,
  normalizeMessChatSettings,
  type ChatMessage,
  type ChatReadCursor,
  type ChatReplyPreview,
  type MentionCandidate,
  type MessChatSettings,
} from '../lib/chatEngine';
import {
  editChatMessage,
  fetchChatMessageById,
  fetchOlderChatMessages,
  markMessChatRead,
  saveMessChatSettings,
  sendChatMessage,
  softDeleteChatMessage,
  subscribeLatestChatMessages,
  subscribeMessChatReads,
  subscribeMessChatSettings,
  subscribePinnedChatMessages,
  togglePinChatMessage,
} from '../lib/chatService';
import { getTodayDhakaYMD } from '../lib/dateUtils';
import { db } from '../lib/firebase';
import type { MessMember } from '../lib/messService';
import type { OfflineChatSendItem } from '../lib/offlineSyncEngine';

interface FailedChatDraft {
  clientId: string;
  messId: string;
  text: string;
  replyToId: string | null;
  replyPreview: ChatReplyPreview | null;
  mentions: string[];
  createdAtMs: number;
  errorText: string;
}

function getInitials(name: string): string {
  const trimmed = name.trim();
  if (!trimmed) return '?';
  const parts = trimmed.split(/\s+/);
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0] ?? ''}${parts[1][0] ?? ''}`.toUpperCase();
}

function renderMessageTextWithMentions(
  text: string,
  mentionNames: ReadonlyArray<string>,
  isOwn: boolean,
  onNavigateInternal?: (path: string) => void
): React.ReactNode {
  const validNames = Array.from(
    new Set(
      mentionNames
        .map((n) => n.trim())
        .filter((n) => n.length > 0)
    )
  ).sort((a, b) => b.length - a.length);

  const linkPattern = '(\\/app\\/(?:polls|meetings)(?:\\?[^\\s]+)?)';
  const mentionPattern =
    validNames.length > 0
      ? `(@(?:${validNames
          .map((n) => n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))
          .join('|')}))(?![\\p{L}\\p{N}_])`
      : null;

  const combinedSource = mentionPattern
    ? `${linkPattern}|${mentionPattern}`
    : linkPattern;
  const regex = new RegExp(combinedSource, 'giu');
  const parts = text.split(regex);

  return parts.map((part, idx) => {
    if (!part) return null;
    if (onNavigateInternal && /^\/app\/(?:polls|meetings)(?:\?[^\s]+)?$/i.test(part)) {
      return (
        <button
          key={idx}
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            onNavigateInternal(part);
          }}
          className={`underline underline-offset-2 font-bold cursor-pointer break-all text-left ${
            isOwn ? 'text-white hover:text-white/85' : 'text-[#0B5D3B] hover:text-[#063D27]'
          }`}
        >
          {part}
        </button>
      );
    }
    if (
      part.startsWith('@') &&
      validNames.some((n) => `@${n}`.toLowerCase() === part.toLowerCase())
    ) {
      return (
        <span
          key={idx}
          className={
            isOwn
              ? 'font-extrabold underline decoration-white/60 underline-offset-2'
              : 'font-bold text-[#0B5D3B] bg-[#EAF4EE] px-1 rounded'
          }
        >
          {part}
        </span>
      );
    }
    return <React.Fragment key={idx}>{part}</React.Fragment>;
  });
}

export const MessChatPage: React.FC = () => {
  const { user, profile, authReady } = useAuth();
  const {
    messes,
    selectedMess,
    members,
    messesLoading,
    selectMess,
    patchLocalMess,
  } = useMess();
  const {
    isOnline,
    outboxItems,
    syncing,
    retryingItemId,
    enqueueOfflineWrite,
    retryOfflineWrite,
    discardOfflineWrite,
  } = useOfflineSync();
  const { lang, t, bi } = usePreferences();
  const { showToast } = useToast();
  const navigate = useNavigate();
  const location = useLocation();
  const [searchParams, setSearchParams] = useSearchParams();

  const urlMessId = searchParams.get('mess');
  const urlMsgId = searchParams.get('msg');

  // Sync mess selection if deep-linked via ?mess=...
  useEffect(() => {
    if (!urlMessId || messesLoading) return;
    if (selectedMess?.id === urlMessId) return;
    const target = messes.find((m) => m.id === urlMessId);
    if (target && target.myStatus === 'active' && !target.closed && !target.deactivated) {
      void selectMess(urlMessId);
    }
  }, [urlMessId, messesLoading, selectedMess?.id, messes, selectMess]);

  const messId = selectedMess?.id ?? '';
  const isLeft = selectedMess?.myStatus === 'left';
  const isDeactivated = Boolean(selectedMess?.deactivated);
  const isActiveMember = Boolean(
    selectedMess && selectedMess.myStatus === 'active' && !selectedMess.deactivated
  );
  const isActiveManager = Boolean(
    selectedMess &&
      selectedMess.myRole === 'manager' &&
      selectedMess.myStatus === 'active' &&
      !selectedMess.deactivated
  );

  // Realtime chat state
  const [latestMessages, setLatestMessages] = useState<ChatMessage[]>([]);
  const [olderMessages, setOlderMessages] = useState<ChatMessage[]>([]);
  const [latestReady, setLatestReady] = useState(false);
  const [readsReady, setReadsReady] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [chatRetryTick, setChatRetryTick] = useState(0);
  const [hasMore, setHasMore] = useState(false);
  const [loadingOlder, setLoadingOlder] = useState(false);
  const [pinnedServerMessages, setPinnedServerMessages] = useState<ChatMessage[]>([]);
  const [chatReads, setChatReads] = useState<ChatReadCursor[]>([]);
  const [chatSettings, setChatSettings] = useState<MessChatSettings>(() =>
    normalizeMessChatSettings(selectedMess ?? undefined)
  );

  // Unread divider captured once per mess open
  const [initialFirstUnreadId, setInitialFirstUnreadId] = useState<string | null>(null);
  const unreadCapturedForMessRef = useRef<string | null>(null);

  // Scroll refs & helpers
  const feedRef = useRef<HTMLDivElement | null>(null);
  const composerRef = useRef<HTMLTextAreaElement | null>(null);
  const oldestCursorRef = useRef<QueryDocumentSnapshot | null>(null);
  const initialScrollDoneForMessRef = useRef<string | null>(null);
  const deepLinkHandledRef = useRef<string | null>(null);
  const prependAnchorHeightRef = useRef<number | null>(null);
  const [showScrollBottomBtn, setShowScrollBottomBtn] = useState(false);
  const [highlightedMsgId, setHighlightedMsgId] = useState<string | null>(null);
  const highlightTimerRef = useRef<number | null>(null);

  // Composer & Actions state
  const [draftText, setDraftText] = useState('');
  const [pickedMentions, setPickedMentions] = useState<Array<{ uid: string; name: string }>>([]);
  const [replyTo, setReplyTo] = useState<ChatMessage | null>(null);
  const [editingMsg, setEditingMsg] = useState<ChatMessage | null>(null);
  const [sending, setSending] = useState(false);
  const [failedDrafts, setFailedDrafts] = useState<FailedChatDraft[]>([]);

  // @mention autocomplete state
  const [mentionQuery, setMentionQuery] = useState<string | null>(null);
  const [mentionStartIdx, setMentionStartIdx] = useState<number>(-1);

  // Modals / Sheets
  const [pinnedExpanded, setPinnedExpanded] = useState(false);
  const [actionSheetMsg, setActionSheetMsg] = useState<ChatMessage | null>(null);
  const [deleteConfirmMsg, setDeleteConfirmMsg] = useState<ChatMessage | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [pinReplaceTarget, setPinReplaceTarget] = useState<ChatMessage | null>(null);
  const [pinningId, setPinningId] = useState<string | null>(null);
  const [pinnedViewerMsg, setPinnedViewerMsg] = useState<ChatMessage | null>(null);
  const [seenModalOpen, setSeenModalOpen] = useState(false);
  const [settingsModalOpen, setSettingsModalOpen] = useState(false);
  const [settingsEnabledInput, setSettingsEnabledInput] = useState(true);
  const [settingsManagerOnlyInput, setSettingsManagerOnlyInput] = useState(false);
  const [savingSettings, setSavingSettings] = useState(false);

  // Clock tick for accurate 15-minute edit expiry in UI
  const [nowMs, setNowMs] = useState(() => Date.now());
  useEffect(() => {
    const timer = window.setInterval(() => setNowMs(Date.now()), 30_000);
    return () => window.clearInterval(timer);
  }, []);

  // Reset state cleanly when switching messes
  useEffect(() => {
    setLatestMessages([]);
    setOlderMessages([]);
    setLatestReady(false);
    setReadsReady(false);
    setLoadError(null);
    setHasMore(false);
    setLoadingOlder(false);
    setPinnedServerMessages([]);
    setChatReads([]);
    setInitialFirstUnreadId(null);
    unreadCapturedForMessRef.current = null;
    oldestCursorRef.current = null;
    initialScrollDoneForMessRef.current = null;
    deepLinkHandledRef.current = null;
    setReplyTo(null);
    setEditingMsg(null);
    setDraftText('');
    setPickedMentions([]);
    setMentionQuery(null);
    setPinnedExpanded(false);
    setActionSheetMsg(null);
    setDeleteConfirmMsg(null);
    setPinReplaceTarget(null);
    setPinnedViewerMsg(null);
    setSeenModalOpen(false);
    setSettingsModalOpen(false);
    setChatSettings(normalizeMessChatSettings(selectedMess ?? undefined));
  }, [messId]);

  // Subscribe to realtime latest messages, pinned messages, read markers, and mess settings
  useEffect(() => {
    if (!user || !messId || !isActiveMember) {
      setLatestReady(true);
      setReadsReady(true);
      return;
    }

    const unsubMsgs = subscribeLatestChatMessages({
      messId,
      onData: ({ messages, hasMore: more, oldestDoc }) => {
        setLatestMessages(messages);
        if (olderMessages.length === 0) {
          oldestCursorRef.current = oldestDoc;
          setHasMore(more);
        }
        setLatestReady(true);
        setLoadError(null);
      },
      onError: (err) => {
        const code =
          err && typeof err === 'object' && 'code' in err
            ? String((err as { code?: unknown }).code ?? '')
            : '';
        setLoadError(code || 'unknown');
        setLatestReady(true);
      },
    });

    const unsubPinned = subscribePinnedChatMessages({
      messId,
      onData: (list) => setPinnedServerMessages(list),
    });

    const unsubReads = subscribeMessChatReads({
      messId,
      onData: (list) => {
        setChatReads(list);
        setReadsReady(true);
      },
      onError: () => {
        setReadsReady(true);
      },
    });

    const unsubSettings = subscribeMessChatSettings({
      messId,
      onData: (next) => {
        setChatSettings(next);
        patchLocalMess(messId, {
          chatEnabled: next.chatEnabled,
          chatManagerOnly: next.chatManagerOnly,
        });
      },
    });

    return () => {
      unsubMsgs();
      unsubPinned();
      unsubReads();
      unsubSettings();
    };
  }, [user?.uid, messId, isActiveMember, chatRetryTick]);

  const allMessages = useMemo(
    () => mergeChatMessagesAsc(olderMessages, latestMessages),
    [olderMessages, latestMessages]
  );

  const pinnedMessages = useMemo(
    () => getActivePinnedMessages(pinnedServerMessages),
    [pinnedServerMessages]
  );

  const memberByUid = useMemo(() => {
    const map = new Map<string, MessMember>();
    for (const m of members) {
      if (m.uid) map.set(m.uid, m);
    }
    return map;
  }, [members]);

  const mentionCandidates = useMemo(
    () => (user ? getMentionableMembers(members, user.uid) : []),
    [members, user]
  );

  const allMentionHighlightNames = useMemo(
    () =>
      members
        .filter((m) => m.status === 'active' && !m.isOffline)
        .map((m) => m.name),
    [members]
  );

  const activeChatCount = useMemo(
    () => getActiveChatAppMembersCount(members),
    [members]
  );

  const totalActiveMembersCount = useMemo(
    () => members.filter((m) => m.status === 'active').length,
    [members]
  );

  const filteredMentionCandidates = useMemo<MentionCandidate[]>(() => {
    if (mentionQuery === null) return [];
    const q = mentionQuery.trim().toLowerCase();
    if (!q) return mentionCandidates.slice(0, 8);
    return mentionCandidates
      .filter((c) => c.name.toLowerCase().includes(q))
      .slice(0, 8);
  }, [mentionQuery, mentionCandidates]);

  // Capture initial unread divider once both latestMessages & chatReads have loaded
  useEffect(() => {
    if (!user || !messId || !isActiveMember || !latestReady || !readsReady) return;
    if (unreadCapturedForMessRef.current !== messId) {
      unreadCapturedForMessRef.current = messId;
      const myRead = chatReads.find(
        (r) => r.uid === user.uid || r.memberId === user.uid
      );
      const summary = computeChatUnreadSummary({
        messages: latestMessages,
        lastReadAtMs: myRead?.lastReadAtMs ?? 0,
        lastReadMessageId: myRead?.lastReadMessageId ?? null,
        viewerUid: user.uid,
      });
      setInitialFirstUnreadId(summary.firstUnreadMessageId);
    }
  }, [user, messId, isActiveMember, latestReady, readsReady, chatReads, latestMessages]);

  // Update read cursor whenever messages are loaded/arriving while active on chat
  const lastMarkedMsgIdRef = useRef<string | null>(null);
  useEffect(() => {
    lastMarkedMsgIdRef.current = null;
  }, [messId]);

  useEffect(() => {
    if (!user || !messId || !isActiveMember || !latestReady || !readsReady) return;
    if (!isOnline) return;
    const latestNonDeleted = [...latestMessages]
      .reverse()
      .find((m) => !m.deleted && m.createdAtMs > 0);
    if (!latestNonDeleted) return;
    if (lastMarkedMsgIdRef.current === latestNonDeleted.id) return;
    lastMarkedMsgIdRef.current = latestNonDeleted.id;
    void markMessChatRead({
      messId,
      uid: user.uid,
      lastReadMessageId: latestNonDeleted.id,
    });
  }, [user, messId, isActiveMember, latestReady, readsReady, isOnline, latestMessages]);

  const highlightMessage = useCallback((targetId: string) => {
    if (highlightTimerRef.current) {
      window.clearTimeout(highlightTimerRef.current);
    }
    setHighlightedMsgId(targetId);
    highlightTimerRef.current = window.setTimeout(() => {
      setHighlightedMsgId(null);
    }, 2600);
  }, []);

  const scrollToMessageId = useCallback(
    (targetId: string): boolean => {
      const container = feedRef.current;
      if (!container) return false;
      const el = container.querySelector<HTMLElement>(`[data-msg-id="${CSS.escape(targetId)}"]`);
      if (!el) return false;
      el.scrollIntoView({ behavior: 'smooth', block: 'center' });
      highlightMessage(targetId);
      return true;
    },
    [highlightMessage]
  );

  const scrollToBottom = useCallback((behavior: ScrollBehavior = 'smooth') => {
    const container = feedRef.current;
    if (!container) return;
    container.scrollTo({ top: container.scrollHeight, behavior });
  }, []);

  // Preserve scroll position when older messages are prepended
  useLayoutEffect(() => {
    const prevHeight = prependAnchorHeightRef.current;
    const container = feedRef.current;
    if (prevHeight !== null && container) {
      const delta = container.scrollHeight - prevHeight;
      if (delta > 0) {
        container.scrollTop += delta;
      }
      prependAnchorHeightRef.current = null;
    }
  }, [olderMessages.length]);

  // Initial scroll (deep-link ?msg=... OR unread divider OR bottom)
  useEffect(() => {
    if (!latestReady || !readsReady || !messId) return;
    const container = feedRef.current;
    if (!container) return;

    if (urlMsgId && deepLinkHandledRef.current !== `${messId}:${urlMsgId}`) {
      if (scrollToMessageId(urlMsgId)) {
        deepLinkHandledRef.current = `${messId}:${urlMsgId}`;
        initialScrollDoneForMessRef.current = messId;
        return;
      }
    }

    if (initialScrollDoneForMessRef.current !== messId) {
      initialScrollDoneForMessRef.current = messId;
      if (initialFirstUnreadId && scrollToMessageId(initialFirstUnreadId)) {
        return;
      }
      container.scrollTop = container.scrollHeight;
    }
  }, [latestReady, readsReady, messId, urlMsgId, initialFirstUnreadId, scrollToMessageId, allMessages.length]);

  // Auto-scroll on incoming messages if already near bottom
  const prevLatestLenRef = useRef(0);
  useEffect(() => {
    const container = feedRef.current;
    if (!container || initialScrollDoneForMessRef.current !== messId) {
      prevLatestLenRef.current = latestMessages.length;
      return;
    }
    const distanceFromBottom =
      container.scrollHeight - container.scrollTop - container.clientHeight;
    if (latestMessages.length > prevLatestLenRef.current && distanceFromBottom < 180) {
      requestAnimationFrame(() => scrollToBottom('smooth'));
    }
    prevLatestLenRef.current = latestMessages.length;
  }, [latestMessages.length, messId, scrollToBottom]);

  // Load older messages handler
  const handleLoadOlder = useCallback(async () => {
    if (!messId || !hasMore || loadingOlder || !oldestCursorRef.current) return;
    if (!isOnline) {
      showToast(t('common.offlineDisabled'), 'error');
      return;
    }
    setLoadingOlder(true);
    if (feedRef.current) {
      prependAnchorHeightRef.current = feedRef.current.scrollHeight;
    }
    try {
      const res = await fetchOlderChatMessages({
        messId,
        beforeDoc: oldestCursorRef.current,
      });
      oldestCursorRef.current = res.oldestDoc ?? oldestCursorRef.current;
      setHasMore(res.hasMore);
      setOlderMessages((prev) => mergeChatMessagesAsc(prev, res.messages));
    } catch (err) {
      console.error('Failed to load older chat messages:', err);
      prependAnchorHeightRef.current = null;
      showToast(bi('পুরনো মেসেজ লোড করা যায়নি', 'Could not load older messages'), 'error');
    } finally {
      setLoadingOlder(false);
    }
  }, [messId, hasMore, loadingOlder, isOnline, showToast, t, bi]);

  const handleFeedScroll = () => {
    const el = feedRef.current;
    if (!el) return;
    const distanceFromBottom = el.scrollHeight - el.scrollTop - el.clientHeight;
    setShowScrollBottomBtn(distanceFromBottom > 240);
    if (el.scrollTop < 48 && hasMore && !loadingOlder && isOnline) {
      void handleLoadOlder();
    }
  };

  // Pending offline sends + failed local drafts for this mess
  const pendingOfflineMsgs = useMemo(
    () =>
      outboxItems.filter(
        (item): item is OfflineChatSendItem =>
          item.kind === 'chat_send' && item.messId === messId
      ),
    [outboxItems, messId]
  );

  const visibleFailedDrafts = useMemo(
    () => failedDrafts.filter((d) => d.messId === messId),
    [failedDrafts, messId]
  );

  // Own latest non-deleted message for "দেখেছেন N জন"
  const myLatestSentMessage = useMemo(() => {
    if (!user) return null;
    for (let i = allMessages.length - 1; i >= 0; i -= 1) {
      const m = allMessages[i];
      if (m.senderId === user.uid && !m.deleted && m.createdAtMs > 0) {
        return m;
      }
    }
    return null;
  }, [allMessages, user]);

  const myLatestSeenStats = useMemo(() => {
    if (!myLatestSentMessage) return null;
    return computeMessageSeenStats({
      message: myLatestSentMessage,
      reads: chatReads,
      members,
    });
  }, [myLatestSentMessage, chatReads, members]);

  const canSendNow = canSendChatMessage({
    isActiveMember,
    isActiveManager,
    messDeactivated: isDeactivated,
    chatEnabled: chatSettings.chatEnabled,
    chatManagerOnly: chatSettings.chatManagerOnly,
  });

  // Update composer text & detect @mention trigger
  const handleDraftChange = (e: React.ChangeEvent<HTMLTextAreaElement>) => {
    const val = e.target.value;
    setDraftText(val);

    // Auto-resize textarea cleanly
    const el = e.target;
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight, 128)}px`;

    const caret = el.selectionStart ?? val.length;
    const beforeCaret = val.slice(0, caret);
    const match = /(?:^|\s)@([^\s@]{0,24})$/.exec(beforeCaret);
    if (match) {
      setMentionQuery(match[1]);
      setMentionStartIdx(beforeCaret.lastIndexOf('@'));
    } else {
      setMentionQuery(null);
      setMentionStartIdx(-1);
    }
  };

  const handleInsertMention = (candidate: MentionCandidate) => {
    const el = composerRef.current;
    const insertion = `@${candidate.name} `;
    let nextText = draftText;
    let nextCaret = draftText.length;

    if (mentionStartIdx >= 0 && el) {
      const caret = el.selectionStart ?? draftText.length;
      const before = draftText.slice(0, mentionStartIdx);
      const after = draftText.slice(caret);
      nextText = `${before}${insertion}${after}`;
      nextCaret = before.length + insertion.length;
    } else {
      const prefix =
        draftText.length > 0 && !/\s$/.test(draftText) ? ' ' : '';
      nextText = `${draftText}${prefix}${insertion}`;
      nextCaret = nextText.length;
    }

    setDraftText(nextText.slice(0, CHAT_CONSTRAINTS.TEXT_MAX));
    setPickedMentions((prev) =>
      prev.some((p) => p.uid === candidate.uid)
        ? prev
        : [...prev, { uid: candidate.uid, name: candidate.name }]
    );
    setMentionQuery(null);
    setMentionStartIdx(-1);

    requestAnimationFrame(() => {
      if (composerRef.current) {
        composerRef.current.focus();
        composerRef.current.setSelectionRange(nextCaret, nextCaret);
      }
    });
  };

  const handleTriggerAtButton = () => {
    if (!canSendNow) return;
    const prefix =
      draftText.length > 0 && !/\s$/.test(draftText) ? `${draftText} @` : `${draftText}@`;
    if (prefix.length > CHAT_CONSTRAINTS.TEXT_MAX) return;
    setDraftText(prefix);
    setMentionStartIdx(prefix.length - 1);
    setMentionQuery('');
    requestAnimationFrame(() => {
      composerRef.current?.focus();
    });
  };

  const senderDisplayName = useMemo(() => {
    if (!user) return 'সদস্য';
    return (
      memberByUid.get(user.uid)?.name ||
      profile?.name ||
      user.displayName ||
      'সদস্য'
    );
  }, [user, memberByUid, profile?.name]);

  const handleSubmitMessage = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (!selectedMess || !user || !canSendNow || sending) return;

    const trimmed = draftText.trim();
    if (!trimmed) return;

    const mentions = extractMentionedUids(
      trimmed,
      mentionCandidates,
      pickedMentions
    );

    // Edit existing message flow (online only, <= 15 mins)
    if (editingMsg) {
      if (!isOnline) {
        showToast(t('common.offlineDisabled'), 'error');
        return;
      }
      if (!canEditChatMessage(editingMsg, user.uid, Date.now())) {
        showToast(
          bi(
            '১৫ মিনিট পার হয়ে গেছে — এখন আর এডিট করা যাবে না',
            '15 minutes passed — this message can no longer be edited'
          ),
          'error'
        );
        setEditingMsg(null);
        setDraftText('');
        return;
      }
      setSending(true);
      try {
        await editChatMessage({
          messId: selectedMess.id,
          messageId: editingMsg.id,
          text: trimmed,
          mentions,
        });
        setEditingMsg(null);
        setDraftText('');
        setPickedMentions([]);
        if (composerRef.current) composerRef.current.style.height = 'auto';
        showToast(bi('মেসেজ এডিট হয়েছে ✓', 'Message edited ✓'));
      } catch (err) {
        console.error('Edit message failed:', err);
        showToast(bi('মেসেজ এডিট করা যায়নি', 'Could not edit message'), 'error');
      } finally {
        setSending(false);
      }
      return;
    }

    // Create new message flow
    const clientId = doc(collection(db, 'messes', selectedMess.id, 'chatMessages')).id;
    const replyPreview: ChatReplyPreview | null = replyTo
      ? {
          senderName: replyTo.senderName.slice(0, CHAT_CONSTRAINTS.SENDER_NAME_MAX),
          textSnippet: buildReplySnippet(replyTo),
        }
      : null;

    // Reset composer optimistically so user can keep typing fast
    const capturedReplyToId = replyTo?.id ?? null;
    setDraftText('');
    setReplyTo(null);
    setPickedMentions([]);
    setMentionQuery(null);
    if (composerRef.current) composerRef.current.style.height = 'auto';

    if (!isOnline) {
      enqueueOfflineWrite({
        id: clientId,
        kind: 'chat_send',
        messId: selectedMess.id,
        messName: selectedMess.name,
        senderId: user.uid,
        senderName: senderDisplayName,
        text: trimmed.slice(0, CHAT_CONSTRAINTS.TEXT_MAX),
        replyToId: capturedReplyToId,
        replyPreview,
        mentions,
        createdAtMs: Date.now(),
      });
      requestAnimationFrame(() => scrollToBottom('smooth'));
      return;
    }

    setSending(true);
    try {
      await sendChatMessage({
        clientId,
        messId: selectedMess.id,
        messName: selectedMess.name,
        senderId: user.uid,
        senderName: senderDisplayName,
        text: trimmed,
        replyToId: capturedReplyToId,
        replyPreview,
        mentions,
        members,
      });
      requestAnimationFrame(() => scrollToBottom('smooth'));
    } catch (err) {
      console.error('Send message failed:', err);
      setFailedDrafts((prev) => [
        ...prev,
        {
          clientId,
          messId: selectedMess.id,
          text: trimmed,
          replyToId: capturedReplyToId,
          replyPreview,
          mentions,
          createdAtMs: Date.now(),
          errorText: bi('পাঠানো যায়নি', 'Failed to send'),
        },
      ]);
      requestAnimationFrame(() => scrollToBottom('smooth'));
    } finally {
      setSending(false);
    }
  };

  const handleRetryFailedDraft = async (draft: FailedChatDraft) => {
    if (!selectedMess || !user) return;
    if (!isOnline) {
      enqueueOfflineWrite({
        id: draft.clientId,
        kind: 'chat_send',
        messId: selectedMess.id,
        messName: selectedMess.name,
        senderId: user.uid,
        senderName: senderDisplayName,
        text: draft.text,
        replyToId: draft.replyToId,
        replyPreview: draft.replyPreview,
        mentions: draft.mentions,
        createdAtMs: draft.createdAtMs,
      });
      setFailedDrafts((prev) => prev.filter((d) => d.clientId !== draft.clientId));
      return;
    }

    setFailedDrafts((prev) => prev.filter((d) => d.clientId !== draft.clientId));
    try {
      await sendChatMessage({
        clientId: draft.clientId,
        messId: selectedMess.id,
        messName: selectedMess.name,
        senderId: user.uid,
        senderName: senderDisplayName,
        text: draft.text,
        replyToId: draft.replyToId,
        replyPreview: draft.replyPreview,
        mentions: draft.mentions,
        members,
      });
    } catch {
      setFailedDrafts((prev) => [...prev, draft]);
    }
  };

  const handleComposerKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Escape' && mentionQuery !== null) {
      e.preventDefault();
      setMentionQuery(null);
      return;
    }
    if (e.key === 'Enter' && !e.shiftKey) {
      if (mentionQuery !== null && filteredMentionCandidates.length > 0) {
        e.preventDefault();
        handleInsertMention(filteredMentionCandidates[0]);
        return;
      }
      // Desktop quick-send on Enter (allow newline on Shift+Enter; coarse pointers prefer newline or Send button)
      if (typeof window !== 'undefined' && window.matchMedia('(pointer: fine)').matches) {
        e.preventDefault();
        void handleSubmitMessage();
      }
    }
  };

  const handleCopyMessage = async (msg: ChatMessage) => {
    try {
      await navigator.clipboard.writeText(msg.text);
      showToast(t('common.saved').includes('✓') ? bi('কপি হয়েছে ✓', 'Copied ✓') : 'Copied ✓');
    } catch {
      showToast(bi('কপি করা যায়নি', 'Could not copy'), 'error');
    }
  };

  const handleStartReply = (msg: ChatMessage) => {
    setEditingMsg(null);
    setReplyTo(msg);
    setActionSheetMsg(null);
    requestAnimationFrame(() => composerRef.current?.focus());
  };

  const handleStartEdit = (msg: ChatMessage) => {
    if (!user || !canEditChatMessage(msg, user.uid, Date.now())) {
      showToast(
        bi('১৫ মিনিট পার হয়ে গেছে — এডিট করা যাবে না', '15 minutes passed — cannot edit'),
        'error'
      );
      setActionSheetMsg(null);
      return;
    }
    setReplyTo(null);
    setEditingMsg(msg);
    setDraftText(msg.text);
    setActionSheetMsg(null);
    requestAnimationFrame(() => {
      if (composerRef.current) {
        composerRef.current.focus();
        composerRef.current.style.height = 'auto';
        composerRef.current.style.height = `${Math.min(
          composerRef.current.scrollHeight,
          128
        )}px`;
      }
    });
  };

  const handlePinRequest = async (
    msg: ChatMessage,
    unpinOldestId?: string | null
  ) => {
    if (!selectedMess || !user || !isActiveManager || pinningId) return;
    if (!isOnline) {
      showToast(t('common.offlineDisabled'), 'error');
      return;
    }
    const nextPinned = !msg.pinned;
    if (
      nextPinned &&
      pinnedMessages.length >= CHAT_CONSTRAINTS.MAX_PINNED &&
      !unpinOldestId
    ) {
      setActionSheetMsg(null);
      setPinReplaceTarget(msg);
      return;
    }

    setPinningId(msg.id);
    setActionSheetMsg(null);
    try {
      await togglePinChatMessage({
        messId: selectedMess.id,
        message: msg,
        nextPinned,
        actorUid: user.uid,
        actorName: senderDisplayName,
        unpinOldestMessageId: unpinOldestId ?? null,
      });
      setPinReplaceTarget(null);
      showToast(
        nextPinned
          ? bi('মেসেজ পিন করা হয়েছে ✓', 'Message pinned ✓')
          : bi('পিন সরানো হয়েছে', 'Message unpinned')
      );
    } catch (err) {
      console.error('Toggle pin failed:', err);
      showToast(bi('পিন বদলানো যায়নি', 'Could not update pin'), 'error');
    } finally {
      setPinningId(null);
    }
  };

  const handleConfirmDeleteMessage = async () => {
    if (!selectedMess || !user || !deleteConfirmMsg || deleting) return;
    if (!isOnline) {
      showToast(t('common.offlineDisabled'), 'error');
      return;
    }
    setDeleting(true);
    try {
      await softDeleteChatMessage({
        messId: selectedMess.id,
        message: deleteConfirmMsg,
        actorUid: user.uid,
        actorName: senderDisplayName,
        isManager: isActiveManager,
      });
      if (editingMsg?.id === deleteConfirmMsg.id) {
        setEditingMsg(null);
        setDraftText('');
      }
      if (replyTo?.id === deleteConfirmMsg.id) {
        setReplyTo(null);
      }
      setDeleteConfirmMsg(null);
      showToast(bi('মেসেজ মুছে ফেলা হয়েছে', 'Message deleted'));
    } catch (err) {
      console.error('Soft delete message failed:', err);
      showToast(bi('মেসেজ মুছা যায়নি', 'Could not delete message'), 'error');
    } finally {
      setDeleting(false);
    }
  };

  const handleJumpToPinned = async (pinnedMsg: ChatMessage) => {
    if (scrollToMessageId(pinnedMsg.id)) {
      setPinnedExpanded(false);
      return;
    }
    if (selectedMess) {
      const fresh = await fetchChatMessageById({
        messId: selectedMess.id,
        messageId: pinnedMsg.id,
      });
      setPinnedViewerMsg(fresh ?? pinnedMsg);
    }
  };

  const handleOpenSettingsModal = () => {
    setSettingsEnabledInput(chatSettings.chatEnabled);
    setSettingsManagerOnlyInput(chatSettings.chatManagerOnly);
    setSettingsModalOpen(true);
  };

  const handleSaveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedMess || !user || !isActiveManager || savingSettings) return;
    if (!isOnline) {
      showToast(t('common.offlineDisabled'), 'error');
      return;
    }
    setSavingSettings(true);
    try {
      await saveMessChatSettings({
        messId: selectedMess.id,
        actorUid: user.uid,
        actorName: senderDisplayName,
        chatEnabled: settingsEnabledInput,
        chatManagerOnly: settingsManagerOnlyInput,
        prevChatEnabled: chatSettings.chatEnabled,
        prevChatManagerOnly: chatSettings.chatManagerOnly,
      });
      patchLocalMess(selectedMess.id, {
        chatEnabled: settingsEnabledInput,
        chatManagerOnly: settingsManagerOnlyInput,
      });
      setSettingsModalOpen(false);
      showToast(t('common.saved'));
    } catch (err) {
      console.error('Save chat settings failed:', err);
      showToast(bi('সেটিংস সেভ করা যায়নি', 'Could not save settings'), 'error');
    } finally {
      setSavingSettings(false);
    }
  };

  // Clear deep-link ?msg param after scroll so switching back doesn't jump repeatedly
  useEffect(() => {
    if (urlMsgId && deepLinkHandledRef.current === `${messId}:${urlMsgId}`) {
      const nextParams = new URLSearchParams(searchParams);
      nextParams.delete('msg');
      setSearchParams(nextParams, { replace: true });
    }
  }, [urlMsgId, messId, searchParams, setSearchParams]);

  if (!authReady || messesLoading) {
    return (
      <div className="h-[calc(100dvh-var(--env-bar-height))] bg-[#F7F8F5] flex flex-col">
        <header className="h-16 bg-white border-b border-[#E3E9E4] px-4 flex items-center gap-3 shrink-0">
          <div className="w-9 h-9 rounded-xl bg-[#EAF4EE] animate-pulse" />
          <div className="space-y-1.5">
            <div className="h-4 w-28 rounded bg-[#EAF4EE] animate-pulse" />
            <div className="h-3 w-36 rounded bg-[#F1F5F2] animate-pulse" />
          </div>
        </header>
        <div className="flex-1 max-w-[1280px] w-full mx-auto px-4 py-6 space-y-4">
          <div className="h-14 w-3/4 rounded-2xl bg-white border border-[#E3E9E4] animate-pulse" />
          <div className="h-14 w-2/3 ml-auto rounded-2xl bg-[#EAF4EE] animate-pulse" />
          <div className="h-16 w-4/5 rounded-2xl bg-white border border-[#E3E9E4] animate-pulse" />
        </div>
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
  const todayYMD = getTodayDhakaYMD();

  const handleBack = () => {
    const state = location.state as { backTo?: string } | null;
    if (state?.backTo) {
      navigate(state.backTo);
      return;
    }
    navigate(`/app/more${messQuery}`);
  };

  // Locked / Revoked View for Left or Deactivated Mess
  if (!isActiveMember) {
    return (
      <div className="min-h-[calc(100dvh-var(--env-bar-height))] bg-[#F7F8F5] text-[#14201A] flex flex-col">
        <header className="lg:hidden sticky top-[var(--env-bar-height)] z-40 h-14 sm:h-16 bg-white border-b border-[#E3E9E4] shrink-0">
          <div className="max-w-[1280px] h-full mx-auto px-4 flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0">
              <button
                type="button"
                onClick={handleBack}
                aria-label={t('common.back')}
                className="w-11 h-11 -ml-2 rounded-xl hover:bg-[#F7F8F5] text-[#14201A] flex items-center justify-center shrink-0 cursor-pointer"
              >
                <ArrowLeft className="w-5 h-5" />
              </button>
              <div className="min-w-0">
                <h1 className="text-lg font-bold text-[#14201A] truncate">
                  {t('more.chat')}
                </h1>
                <p className="text-xs font-medium text-[#5B6B62] truncate">
                  {selectedMess.name}
                </p>
              </div>
            </div>
            <NotificationBell />
          </div>
        </header>
        <main className="max-w-[1280px] w-full mx-auto px-4 sm:px-6 xl:px-8 py-8">
          <div className="rounded-2xl bg-white border border-[#E3E9E4] shadow-soft p-6 sm:p-8 text-center space-y-3">
            <span className="w-12 h-12 mx-auto rounded-2xl bg-[#FFFBEB] text-[#D97706] flex items-center justify-center">
              <Lock className="w-6 h-6" />
            </span>
            <h2 className="text-base sm:text-lg font-bold text-[#14201A]">
              {isLeft
                ? bi('চ্যাট অ্যাক্সেস বন্ধ', 'Chat access removed')
                : bi('মেস নিষ্ক্রিয় করা হয়েছে', 'Mess deactivated')}
            </h2>
            <p className="text-sm text-[#5B6B62] max-w-md mx-auto leading-relaxed">
              {isLeft
                ? bi(
                    'আপনি এই মেস ছেড়ে গেছেন। কেবল বর্তমান সক্রিয় সদস্যরাই মেস চ্যাট দেখতে ও লিখতে পারেন।',
                    'You left this mess. Only current active members can read and send messages in Mess Chat.'
                  )
                : bi(
                    'এই মেসটি নিষ্ক্রিয় থাকায় চ্যাট বন্ধ আছে।',
                    'Chat is unavailable while this mess is deactivated.'
                  )}
            </p>
            <div className="pt-2">
              <button
                type="button"
                onClick={() => navigate(`/app${messQuery}`)}
                className="min-h-[48px] px-5 rounded-xl bg-[#0B5D3B] hover:bg-[#063D27] text-white text-sm font-bold transition-colors cursor-pointer"
              >
                {bi('হোমে ফিরে যান', 'Go to Home')}
              </button>
            </div>
          </div>
        </main>
      </div>
    );
  }

  return (
    <div className="h-[calc(100dvh-var(--env-bar-height))] lg:h-[calc(100dvh-var(--env-bar-height)-64px)] bg-[#F7F8F5] dark:bg-[#0B120E] text-[#14201A] flex flex-col overflow-hidden">
      {/* Top Bar (Mobile/Tablet only — desktop uses DesktopSidebarShell header + two-pane header) */}
      <header className="lg:hidden z-40 h-14 sm:h-16 bg-white border-b border-[#E3E9E4] shrink-0">
        <div className="max-w-[1280px] h-full mx-auto px-3 sm:px-4 flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5 sm:gap-2 min-w-0">
            <button
              type="button"
              onClick={handleBack}
              aria-label={t('common.back')}
              className="w-11 h-11 -ml-1 rounded-xl hover:bg-[#F7F8F5] text-[#14201A] flex items-center justify-center shrink-0 transition-colors cursor-pointer"
            >
              <ArrowLeft className="w-5 h-5" />
            </button>
            <div className="min-w-0">
              <h1 className="text-base sm:text-lg font-bold text-[#14201A] leading-tight truncate">
                {t('more.chat')}
              </h1>
              <p className="text-xs font-medium text-[#5B6B62] truncate tabular-nums">
                {selectedMess.name} ·{' '}
                {totalActiveMembersCount > activeChatCount
                  ? bi(
                      `${totalActiveMembersCount} জন সদস্য (${activeChatCount} চ্যাটে)`,
                      `${totalActiveMembersCount} members (${activeChatCount} in chat)`
                    )
                  : bi(
                      `${totalActiveMembersCount} জন সদস্য`,
                      `${totalActiveMembersCount} members`
                    )}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1 shrink-0">
            <NotificationBell />
            <button
              type="button"
              onClick={handleOpenSettingsModal}
              aria-label={bi('চ্যাট সেটিংস', 'Chat settings')}
              title={bi('চ্যাট সেটিংস', 'Chat settings')}
              className="w-11 h-11 rounded-xl hover:bg-[#F7F8F5] text-[#5B6B62] hover:text-[#14201A] flex items-center justify-center transition-colors cursor-pointer"
            >
              <Settings className="w-5 h-5" />
            </button>
          </div>
        </div>
      </header>

      <OfflineBanner />

      {/* Desktop Two-Pane Wrapper (List/Info + Thread) */}
      <div className="flex-1 min-h-0 flex flex-col lg:flex-row lg:gap-4 lg:max-w-[1280px] lg:w-full lg:mx-auto lg:px-6 xl:px-8 lg:py-5 overflow-hidden">
        {/* Desktop Left Pane: Room Info + Pinned + Members */}
        <aside className="hidden lg:flex lg:flex-col w-80 xl:w-[340px] shrink-0 rounded-2xl bg-white dark:bg-[#131F19] border border-[#E3E9E4] dark:border-[#24372D] shadow-soft overflow-hidden">
          <div className="p-4 border-b border-[#E3E9E4] dark:border-[#24372D] space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2.5 min-w-0">
                <span className="w-10 h-10 rounded-xl bg-[#EAF4EE] dark:bg-[#1C3A2C] text-[#0B5D3B] dark:text-[#6EE7B7] flex items-center justify-center shrink-0">
                  <MessageCircle className="w-5 h-5" />
                </span>
                <div className="min-w-0">
                  <h2 className="text-sm font-bold text-[#14201A] dark:text-[#F0F5F2] truncate">
                    {selectedMess.name}
                  </h2>
                  <p className="text-[11px] font-medium text-[#5B6B62] dark:text-[#9CB0A5] tabular-nums truncate">
                    {totalActiveMembersCount > activeChatCount
                      ? bi(
                          `${totalActiveMembersCount} জন (${activeChatCount} চ্যাটে)`,
                          `${totalActiveMembersCount} (${activeChatCount} in chat)`
                        )
                      : bi(`${totalActiveMembersCount} জন সদস্য`, `${totalActiveMembersCount} members`)}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={handleOpenSettingsModal}
                aria-label={bi('চ্যাট সেটিংস', 'Chat settings')}
                title={bi('চ্যাট সেটিংস', 'Chat settings')}
                className="w-9 h-9 rounded-xl hover:bg-[#F7F8F5] dark:hover:bg-[#1C2D24] text-[#5B6B62] hover:text-[#14201A] flex items-center justify-center shrink-0 cursor-pointer"
              >
                <Settings className="w-4 h-4" />
              </button>
            </div>
            <div className="rounded-xl bg-[#EAF4EE]/70 dark:bg-[#172B21] px-3 py-2 flex items-center justify-between gap-2">
              <span className="text-xs font-bold text-[#0B5D3B] dark:text-[#6EE7B7] truncate">
                {bi('# সাধারণ-মেস-চ্যাট', '# mess-general')}
              </span>
              <span className="text-[10px] font-bold text-[#0B5D3B] dark:text-[#6EE7B7] tabular-nums">
                {allMessages.length}
              </span>
            </div>
          </div>

          <div className="flex-1 min-h-0 overflow-y-auto no-scrollbar p-3.5 space-y-4">
            {/* Pinned Messages Section */}
            <div className="space-y-2">
              <div className="flex items-center justify-between px-1">
                <span className="text-[11px] font-bold uppercase tracking-wider text-[#5B6B62] dark:text-[#9CB0A5] inline-flex items-center gap-1.5">
                  <Pin className="w-3.5 h-3.5 text-[#0B5D3B]" />
                  {bi('পিন করা মেসেজ', 'Pinned')}
                </span>
                <span className="text-[11px] font-bold text-[#5B6B62] tabular-nums">
                  {pinnedMessages.length}/{CHAT_CONSTRAINTS.MAX_PINNED}
                </span>
              </div>
              {pinnedMessages.length === 0 ? (
                <p className="text-xs text-[#5B6B62] dark:text-[#9CB0A5] bg-[#F7F8F5] dark:bg-[#0D1612] rounded-xl px-3 py-2.5">
                  {bi('এখনো কোনো মেসেজ পিন করা নেই।', 'No pinned messages yet.')}
                </p>
              ) : (
                <div className="space-y-1.5">
                  {pinnedMessages.map((pm) => (
                    <button
                      key={`desk-pin-${pm.id}`}
                      type="button"
                      onClick={() => void handleJumpToPinned(pm)}
                      className="w-full text-left rounded-xl bg-[#F7F8F5] dark:bg-[#0D1612] border border-[#E3E9E4] dark:border-[#24372D] hover:border-[#0B5D3B]/45 px-3 py-2 transition-colors cursor-pointer"
                    >
                      <div className="text-[11px] font-bold text-[#0B5D3B] truncate">
                        {pm.senderName}
                      </div>
                      <p className="text-xs text-[#14201A] dark:text-[#E2EAE5] line-clamp-2 mt-0.5">
                        {buildReplySnippet(pm)}
                      </p>
                    </button>
                  ))}
                </div>
              )}
            </div>

            {/* Active Members Directory */}
            <div className="space-y-2">
              <div className="flex items-center justify-between px-1">
                <span className="text-[11px] font-bold uppercase tracking-wider text-[#5B6B62] dark:text-[#9CB0A5]">
                  {bi('সক্রিয় সদস্য', 'Active Members')}
                </span>
                <span className="text-[11px] font-bold text-[#5B6B62] tabular-nums">
                  {totalActiveMembersCount}
                </span>
              </div>
              <div className="space-y-1">
                {members
                  .filter((m) => m.status === 'active')
                  .map((m) => (
                    <div
                      key={`desk-mem-${m.id}`}
                      className="flex items-center justify-between gap-2 px-2 py-1.5 rounded-xl hover:bg-[#F7F8F5] dark:hover:bg-[#192821] transition-colors"
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        {m.photoURL ? (
                          <img
                            src={m.photoURL}
                            alt={m.name}
                            referrerPolicy="no-referrer"
                            className="w-8 h-8 rounded-full object-cover border border-[#E3E9E4] shrink-0"
                          />
                        ) : (
                          <span className="w-8 h-8 rounded-full bg-[#EAF4EE] text-[#0B5D3B] text-xs font-bold flex items-center justify-center shrink-0">
                            {getInitials(m.name)}
                          </span>
                        )}
                        <div className="min-w-0">
                          <div className="text-xs font-bold text-[#14201A] dark:text-[#F0F5F2] truncate">
                            {m.name}
                          </div>
                          {m.isOffline && (
                            <div className="text-[10px] text-[#5B6B62] truncate">
                              {bi('অফলাইন সদস্য', 'Offline')}
                            </div>
                          )}
                        </div>
                      </div>
                      {m.role === 'manager' && (
                        <span className="rounded-md bg-[#FFF7ED] text-[#C2410C] px-1.5 py-0.5 text-[10px] font-bold shrink-0">
                          {t('role.manager')}
                        </span>
                      )}
                      {m.role !== 'manager' && m.isHelper && (
                        <span className="rounded-md bg-[#EAF4EE] text-[#0B5D3B] px-1.5 py-0.5 text-[10px] font-bold shrink-0">
                          {t('role.helper')}
                        </span>
                      )}
                    </div>
                  ))}
              </div>
            </div>
          </div>

          {/* Quick Mess Shortcuts Footer (fills lower left pane cleanly) */}
          <div className="p-3 border-t border-[#E3E9E4] dark:border-[#24372D] bg-[#F7F8F5]/70 dark:bg-[#0D1612]/70 shrink-0 space-y-2">
            <div className="px-1 text-[11px] font-bold uppercase tracking-wider text-[#5B6B62] dark:text-[#9CB0A5]">
              {bi('দ্রুত যান', 'Quick jump')}
            </div>
            <div className="grid grid-cols-2 gap-1.5">
              <button
                type="button"
                onClick={() => navigate(`/app/hisab${messQuery}`)}
                className="min-h-[38px] px-2.5 rounded-xl bg-white dark:bg-[#131F19] border border-[#E3E9E4] dark:border-[#24372D] hover:border-[#0B5D3B]/40 text-xs font-bold text-[#14201A] dark:text-[#E2EAE5] inline-flex items-center justify-center gap-1.5 whitespace-nowrap transition-colors cursor-pointer"
              >
                <Calculator className="w-3.5 h-3.5 text-[#0B5D3B] dark:text-[#6EE7B7] shrink-0" />
                <span>{bi('হিসাব', 'Hisab')}</span>
              </button>
              <button
                type="button"
                onClick={() => navigate(`/app/bazar${messQuery}`)}
                className="min-h-[38px] px-2.5 rounded-xl bg-white dark:bg-[#131F19] border border-[#E3E9E4] dark:border-[#24372D] hover:border-[#0B5D3B]/40 text-xs font-bold text-[#14201A] dark:text-[#E2EAE5] inline-flex items-center justify-center gap-1.5 whitespace-nowrap transition-colors cursor-pointer"
              >
                <ShoppingBasket className="w-3.5 h-3.5 text-[#F97316] shrink-0" />
                <span>{bi('বাজার', 'Bazar')}</span>
              </button>
              <button
                type="button"
                onClick={() => navigate(`/app/meal${messQuery}`)}
                className="min-h-[38px] px-2.5 rounded-xl bg-white dark:bg-[#131F19] border border-[#E3E9E4] dark:border-[#24372D] hover:border-[#0B5D3B]/40 text-xs font-bold text-[#14201A] dark:text-[#E2EAE5] inline-flex items-center justify-center gap-1.5 whitespace-nowrap transition-colors cursor-pointer"
              >
                <UtensilsCrossed className="w-3.5 h-3.5 text-[#0B5D3B] dark:text-[#6EE7B7] shrink-0" />
                <span>{bi('মিল', 'Meals')}</span>
              </button>
              <button
                type="button"
                onClick={() => navigate(`/app/notices${messQuery}`)}
                className="min-h-[38px] px-2.5 rounded-xl bg-white dark:bg-[#131F19] border border-[#E3E9E4] dark:border-[#24372D] hover:border-[#0B5D3B]/40 text-xs font-bold text-[#14201A] dark:text-[#E2EAE5] inline-flex items-center justify-center gap-1.5 whitespace-nowrap transition-colors cursor-pointer"
              >
                <Bell className="w-3.5 h-3.5 text-[#F97316] shrink-0" />
                <span>{bi('নোটিশ', 'Notices')}</span>
              </button>
            </div>
          </div>
        </aside>

        {/* Right Pane: Thread + Composer */}
        <section className="flex-1 min-w-0 min-h-0 flex flex-col lg:rounded-2xl lg:bg-white lg:dark:bg-[#131F19] lg:border lg:border-[#E3E9E4] lg:dark:border-[#24372D] lg:shadow-soft overflow-hidden">
          {/* Desktop Thread Subheader */}
          <div className="hidden lg:flex items-center justify-between gap-3 px-5 py-3 border-b border-[#E3E9E4] dark:border-[#24372D] shrink-0">
            <div className="min-w-0">
              <h2 className="text-sm font-bold text-[#14201A] dark:text-[#F0F5F2] truncate">
                {t('more.chat')} · {selectedMess.name}
              </h2>
              <p className="text-xs text-[#5B6B62] dark:text-[#9CB0A5] truncate tabular-nums">
                {!chatSettings.chatEnabled
                  ? bi('ম্যানেজার চ্যাট বন্ধ রেখেছেন', 'Chat disabled by manager')
                  : chatSettings.chatManagerOnly
                    ? bi('ঘোষণা মোড — শুধু ম্যানেজার লিখতে পারবেন', 'Announcement mode — managers only')
                    : bi('সক্রিয় সদস্যদের গ্রুপ চ্যাট', 'Active members group chat')}
              </p>
            </div>
            <button
              type="button"
              onClick={handleOpenSettingsModal}
              className="min-h-[36px] px-3 rounded-xl bg-[#F7F8F5] dark:bg-[#1B2B23] hover:bg-[#EAF4EE] text-xs font-bold text-[#14201A] dark:text-[#F0F5F2] inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors cursor-pointer"
            >
              <Settings className="w-3.5 h-3.5" />
              <span>{bi('সেটিংস', 'Settings')}</span>
            </button>
          </div>

          {/* Chat Mode Status Banner (Disabled / Manager-only) */}
          {(!chatSettings.chatEnabled || chatSettings.chatManagerOnly) && (
            <div className="bg-[#FFFBEB] border-b border-[#D97706]/25 px-4 py-2 shrink-0">
              <div className="max-w-[1280px] mx-auto flex items-center gap-2 text-xs sm:text-sm font-semibold text-[#92400E]">
                <ShieldAlert className="w-4 h-4 text-[#D97706] shrink-0" />
                <span>
                  {!chatSettings.chatEnabled
                    ? bi(
                        'ম্যানেজার চ্যাট বন্ধ রেখেছেন — শুধু আগের মেসেজ পড়া যাবে',
                        'Manager disabled chat — read only'
                      )
                    : isActiveManager
                      ? bi(
                          'ঘোষণা মোড চালু — শুধু আপনি মেসেজ পাঠাতে পারবেন',
                          'Announcement mode — only managers can send messages'
                        )
                      : bi(
                          'ঘোষণা মোড — এখন শুধু ম্যানেজার লিখতে পারবেন',
                          'Announcement mode — only managers can write'
                        )}
                </span>
              </div>
            </div>
          )}

          {/* Sticky Pinned Messages Bar (mobile/tablet only; desktop shows in left pane) */}
          {pinnedMessages.length > 0 && (
            <div className="lg:hidden bg-white border-b border-[#E3E9E4] shrink-0 z-30">
              <div className="max-w-[1280px] mx-auto px-3 sm:px-4 py-2">
            {!pinnedExpanded ? (
              <div className="flex items-center justify-between gap-2">
                <button
                  type="button"
                  onClick={() => void handleJumpToPinned(pinnedMessages[pinnedMessages.length - 1])}
                  className="flex-1 min-w-0 flex items-center gap-2.5 text-left py-1 cursor-pointer group"
                >
                  <span className="w-8 h-8 rounded-xl bg-[#EAF4EE] text-[#0B5D3B] flex items-center justify-center shrink-0">
                    <Pin className="w-4 h-4" />
                  </span>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-1.5 text-[11px] font-bold text-[#0B5D3B] tabular-nums">
                      <span>
                        {bi(
                          `পিন করা মেসেজ (${pinnedMessages.length}/${CHAT_CONSTRAINTS.MAX_PINNED})`,
                          `Pinned (${pinnedMessages.length}/${CHAT_CONSTRAINTS.MAX_PINNED})`
                        )}
                      </span>
                      <span className="text-[#CBD5CF]">·</span>
                      <span className="text-[#5B6B62] truncate">
                        {pinnedMessages[pinnedMessages.length - 1].senderName}
                      </span>
                    </div>
                    <p className="text-xs sm:text-sm font-medium text-[#14201A] truncate group-hover:underline">
                      {buildReplySnippet(pinnedMessages[pinnedMessages.length - 1])}
                    </p>
                  </div>
                </button>
                <button
                  type="button"
                  onClick={() => setPinnedExpanded(true)}
                  aria-label={bi('সব পিন দেখুন', 'Show all pinned')}
                  className="w-10 h-10 rounded-xl hover:bg-[#F7F8F5] text-[#5B6B62] flex items-center justify-center shrink-0 cursor-pointer"
                >
                  <ChevronDown className="w-4 h-4" />
                </button>
              </div>
            ) : (
              <div className="space-y-2 py-1">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold text-[#0B5D3B] flex items-center gap-1.5 tabular-nums">
                    <Pin className="w-3.5 h-3.5" />
                    {bi(
                      `পিন করা মেসেজ (${pinnedMessages.length}/${CHAT_CONSTRAINTS.MAX_PINNED})`,
                      `Pinned messages (${pinnedMessages.length}/${CHAT_CONSTRAINTS.MAX_PINNED})`
                    )}
                  </span>
                  <button
                    type="button"
                    onClick={() => setPinnedExpanded(false)}
                    className="w-8 h-8 rounded-lg hover:bg-[#F7F8F5] text-[#5B6B62] flex items-center justify-center cursor-pointer"
                    aria-label={t('common.close')}
                  >
                    <ChevronUp className="w-4 h-4" />
                  </button>
                </div>
                <div className="space-y-1.5 max-h-48 overflow-y-auto">
                  {pinnedMessages.map((pm) => (
                    <div
                      key={pm.id}
                      className="rounded-xl bg-[#F7F8F5] border border-[#E3E9E4] px-3 py-2 flex items-center justify-between gap-2"
                    >
                      <button
                        type="button"
                        onClick={() => void handleJumpToPinned(pm)}
                        className="flex-1 min-w-0 text-left cursor-pointer"
                      >
                        <div className="text-[11px] font-bold text-[#0B5D3B] truncate">
                          {pm.senderName}
                        </div>
                        <p className="text-xs text-[#14201A] line-clamp-2 break-words">
                          {pm.text}
                        </p>
                      </button>
                      {isActiveManager && (
                        <button
                          type="button"
                          disabled={pinningId === pm.id || !isOnline}
                          onClick={() => void handlePinRequest(pm)}
                          aria-label={bi('পিন সরান', 'Unpin')}
                          className="w-9 h-9 rounded-lg hover:bg-white text-[#5B6B62] hover:text-[#DC2626] flex items-center justify-center shrink-0 cursor-pointer disabled:opacity-50"
                        >
                          <PinOff className="w-4 h-4" />
                        </button>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Main Message Feed Column */}
      <div className="relative flex-1 min-h-0 flex flex-col">
        <div
          ref={feedRef}
          onScroll={handleFeedScroll}
          className="flex-1 overflow-y-auto px-3 sm:px-4 py-4"
        >
          <div className="max-w-3xl lg:max-w-none mx-auto space-y-2.5">
            {/* Older Messages Pagination */}
            {hasMore && (
              <div className="flex justify-center pb-2">
                <button
                  type="button"
                  onClick={() => void handleLoadOlder()}
                  disabled={loadingOlder || !isOnline}
                  className="min-h-[42px] px-4 rounded-xl bg-white border border-[#E3E9E4] hover:border-[#0B5D3B]/40 text-xs sm:text-sm font-bold text-[#0B5D3B] inline-flex items-center gap-2 shadow-soft transition-colors disabled:opacity-55 cursor-pointer"
                >
                  {loadingOlder && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                  <span>
                    {loadingOlder
                      ? t('common.loading')
                      : bi('পুরনো মেসেজ লোড করুন', 'Load older messages')}
                  </span>
                </button>
              </div>
            )}

            {/* Loading Skeleton */}
            {!latestReady && (
              <div className="space-y-3 py-2">
                <div className="h-14 w-3/4 rounded-2xl bg-white border border-[#E3E9E4] animate-pulse" />
                <div className="h-14 w-2/3 ml-auto rounded-2xl bg-[#EAF4EE] animate-pulse" />
                <div className="h-16 w-4/5 rounded-2xl bg-white border border-[#E3E9E4] animate-pulse" />
              </div>
            )}

            {/* Load Error */}
            {loadError && (
              <div
                role="alert"
                className="rounded-2xl bg-[#FFFBEB] border border-[#D97706]/30 p-4 space-y-3"
              >
                <div className="flex items-center gap-2.5 text-sm font-semibold text-[#92400E]">
                  <AlertCircle className="w-5 h-5 shrink-0" />
                  <span>
                    {!chatSettings.chatEnabled
                      ? bi('চ্যাট বন্ধ আছে — ম্যানেজার চালু করতে পারবেন।', 'Chat is turned off — the manager can turn it on.')
                      : loadError.includes('permission-denied')
                        ? bi('চ্যাট পড়ার অনুমতি পাওয়া যায়নি। ম্যানেজার চ্যাট সেটিংস দেখুন, তারপর আবার চেষ্টা করুন।', 'No permission to read chat. Check chat settings, then try again.')
                        : bi('চ্যাট লোড করা যায়নি। ইন্টারনেট সংযোগ পরীক্ষা করে আবার চেষ্টা করুন।', 'Could not load chat. Check your connection and try again.')}
                  </span>
                </div>
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => { setLoadError(null); setLatestReady(false); setChatRetryTick((n) => n + 1); }}
                    className="min-h-[44px] px-4 rounded-xl bg-[#0B5D3B] text-white text-sm font-bold cursor-pointer"
                  >
                    {bi('আবার চেষ্টা করুন', 'Try again')}
                  </button>
                  {isActiveManager && (
                    <button
                      type="button"
                      onClick={handleOpenSettingsModal}
                      className="min-h-[44px] px-4 rounded-xl border border-[#D97706]/40 bg-white text-sm font-bold text-[#92400E] cursor-pointer"
                    >
                      {bi('চ্যাট সেটিংস', 'Chat settings')}
                    </button>
                  )}
                </div>
              </div>
            )}

            {/* Empty State */}
            {latestReady &&
              !loadError &&
              allMessages.length === 0 &&
              pendingOfflineMsgs.length === 0 &&
              visibleFailedDrafts.length === 0 && (
                <div className="rounded-2xl bg-white border border-[#E3E9E4] shadow-soft p-8 text-center space-y-2.5 my-6">
                  <span className="w-12 h-12 mx-auto rounded-2xl bg-[#EAF4EE] text-[#0B5D3B] flex items-center justify-center">
                    <MessageCircle className="w-6 h-6" />
                  </span>
                  <h2 className="text-base font-bold text-[#14201A]">
                    {bi('মেস চ্যাটে কোনো মেসেজ নেই', 'No messages in Mess Chat yet')}
                  </h2>
                  <p className="text-xs sm:text-sm text-[#5B6B62] max-w-sm mx-auto leading-relaxed">
                    {bi(
                      'সবার সাথে মেসের বাজার, সময়সূচি বা জরুরি কথা বলতে নিচে মেসেজ লিখুন।',
                      'Write a message below to talk with your messmates.'
                    )}
                  </p>
                </div>
              )}

            {/* Messages with Date Separators & Unread Divider */}
            {latestReady &&
              allMessages.map((msg, idx) => {
                const prev = idx > 0 ? allMessages[idx - 1] : null;
                const ymd = getChatMessageDhakaYMD(msg, todayYMD);
                const prevYmd = prev ? getChatMessageDhakaYMD(prev, todayYMD) : null;
                const showDaySep = ymd !== prevYmd;
                const showUnreadDivider = initialFirstUnreadId === msg.id;

                const isOwn = msg.senderId === user.uid;
                const senderMember = memberByUid.get(msg.senderId);
                const senderIsManager = senderMember?.role === 'manager' && senderMember.status === 'active';
                const senderIsHelper =
                  !senderIsManager &&
                  senderMember?.status === 'active' &&
                  senderMember?.isHelper === true;
                const isHighlighted = highlightedMsgId === msg.id;
                const showSeenStats =
                  isOwn &&
                  myLatestSentMessage?.id === msg.id &&
                  !msg.deleted &&
                  myLatestSeenStats !== null;

                const referencedMsg = msg.replyToId
                  ? allMessages.find((m) => m.id === msg.replyToId)
                  : undefined;

                return (
                  <React.Fragment key={msg.id}>
                    {showDaySep && (
                      <div className="flex items-center justify-center py-2">
                        <span className="rounded-full bg-white border border-[#E3E9E4] px-3 py-1 text-[11px] font-bold text-[#5B6B62] shadow-sm tabular-nums">
                          {formatChatDayLabel(ymd, lang, todayYMD)}
                        </span>
                      </div>
                    )}

                    {showUnreadDivider && (
                      <div className="flex items-center gap-2.5 py-1.5">
                        <div className="flex-1 h-px bg-[#F97316]/45" />
                        <span className="rounded-full bg-[#FFF7ED] border border-[#F97316]/35 text-[#C2410C] px-3 py-0.5 text-[11px] font-bold shrink-0">
                          {bi('নতুন মেসেজ', 'New messages')}
                        </span>
                        <div className="flex-1 h-px bg-[#F97316]/45" />
                      </div>
                    )}

                    <div
                      data-msg-id={msg.id}
                      className={`group flex items-end gap-2 ${
                        isOwn ? 'justify-end' : 'justify-start'
                      } ${
                        isHighlighted
                          ? 'rounded-2xl ring-2 ring-[#F97316] bg-[#FFF7ED]/50 p-1 -m-1 transition-all'
                          : ''
                      }`}
                    >
                      {/* Other member avatar */}
                      {!isOwn && (
                        senderMember?.photoURL ? (
                          <img
                            src={senderMember.photoURL}
                            alt={msg.senderName}
                            referrerPolicy="no-referrer"
                            className="w-8 h-8 rounded-full object-cover border border-[#E3E9E4] shrink-0 mb-1"
                          />
                        ) : (
                          <span className="w-8 h-8 rounded-full bg-[#EAF4EE] text-[#0B5D3B] border border-[#E3E9E4] text-xs font-bold flex items-center justify-center shrink-0 mb-1">
                            {getInitials(msg.senderName)}
                          </span>
                        )
                      )}

                      {/* Desktop quick-actions left of own bubble */}
                      {isOwn && !msg.deleted && (
                        <div className="hidden sm:flex items-center gap-0.5 opacity-0 group-hover:opacity-100 focus-within:opacity-100 transition-opacity mb-1">
                          {canSendNow && (
                            <button
                              type="button"
                              onClick={() => handleStartReply(msg)}
                              aria-label={bi('উত্তর দিন', 'Reply')}
                              className="w-8 h-8 rounded-lg hover:bg-white text-[#5B6B62] flex items-center justify-center cursor-pointer"
                            >
                              <Reply className="w-4 h-4" />
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => setActionSheetMsg(msg)}
                            aria-label={bi('আরও অপশন', 'More actions')}
                            className="w-8 h-8 rounded-lg hover:bg-white text-[#5B6B62] flex items-center justify-center cursor-pointer"
                          >
                            <MoreHorizontal className="w-4 h-4" />
                          </button>
                        </div>
                      )}

                      {/* Bubble Container */}
                      <div className={`max-w-[82%] sm:max-w-[74%] flex flex-col ${isOwn ? 'items-end' : 'items-start'}`}>
                        <div
                          onClick={() => {
                            if (!msg.deleted && window.innerWidth < 640) {
                              setActionSheetMsg(msg);
                            }
                          }}
                          className={`rounded-2xl px-3.5 py-2.5 shadow-soft break-words transition-colors ${
                            msg.deleted
                              ? 'bg-white/80 border border-[#E3E9E4] text-[#5B6B62]'
                              : isOwn
                                ? 'bg-[#0B5D3B] text-white rounded-br-md'
                                : 'bg-white border border-[#E3E9E4] text-[#14201A] rounded-bl-md'
                          }`}
                        >
                          {/* Sender Name for incoming messages */}
                          {!isOwn && (
                            <div className="flex items-center gap-1.5 mb-1">
                              <span
                                className={`text-xs font-bold truncate ${
                                  msg.deleted ? 'text-[#5B6B62]' : 'text-[#0B5D3B]'
                                }`}
                              >
                                {msg.senderName}
                              </span>
                              {senderIsManager && !msg.deleted && (
                                <span className="rounded-full bg-[#FFF7ED] text-[#C2410C] px-1.5 py-0.5 text-[10px] font-bold">
                                  {t('role.manager')}
                                </span>
                              )}
                              {senderIsHelper && !msg.deleted && (
                                <span className="rounded-full bg-[#EAF4EE] text-[#0B5D3B] px-1.5 py-0.5 text-[10px] font-bold">
                                  {t('role.helper')}
                                </span>
                              )}
                            </div>
                          )}

                          {/* Deleted Tombstone */}
                          {msg.deleted ? (
                            <p className="text-xs sm:text-sm italic text-[#5B6B62]">
                              {bi('মেসেজটি মুছে ফেলা হয়েছে', 'This message was deleted')}
                            </p>
                          ) : (
                            <>
                              {/* Pinned Tag */}
                              {msg.pinned && (
                                <div
                                  className={`mb-1.5 inline-flex items-center gap-1 text-[10px] font-bold px-2 py-0.5 rounded-full ${
                                    isOwn
                                      ? 'bg-white/15 text-white'
                                      : 'bg-[#EAF4EE] text-[#0B5D3B]'
                                  }`}
                                >
                                  <Pin className="w-2.5 h-2.5" />
                                  <span>{bi('পিন করা', 'Pinned')}</span>
                                </div>
                              )}

                              {/* Reply / Quote Snippet */}
                              {msg.replyPreview && (
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    if (msg.replyToId) {
                                      scrollToMessageId(msg.replyToId);
                                    }
                                  }}
                                  className={`w-full mb-2 px-2.5 py-1.5 rounded-xl border-l-2 text-left block cursor-pointer ${
                                    isOwn
                                      ? 'bg-white/15 border-white/75 text-white/95'
                                      : 'bg-[#F7F8F5] border-[#0B5D3B] text-[#14201A]'
                                  }`}
                                >
                                  <div className="text-[11px] font-bold truncate">
                                    {msg.replyPreview.senderName}
                                  </div>
                                  <div
                                    className={`text-xs line-clamp-2 ${
                                      isOwn ? 'text-white/80' : 'text-[#5B6B62]'
                                    }`}
                                  >
                                    {referencedMsg?.deleted
                                      ? bi('মুছে ফেলা মেসেজ', 'Deleted message')
                                      : msg.replyPreview.textSnippet}
                                  </div>
                                </button>
                              )}

                              {/* Message Body */}
                              <p className="text-sm sm:text-[15px] leading-relaxed whitespace-pre-wrap break-words">
                                {renderMessageTextWithMentions(
                                  msg.text,
                                  allMentionHighlightNames,
                                  isOwn,
                                  (path) => navigate(path)
                                )}
                              </p>

                              {/* Meta: Edited + Timestamp */}
                              <div
                                className={`mt-1 flex items-center justify-end gap-1.5 text-[10px] font-medium tabular-nums ${
                                  isOwn ? 'text-white/75' : 'text-[#5B6B62]'
                                }`}
                              >
                                {msg.editedAtMs > 0 && (
                                  <span>{bi('সম্পাদিত', 'Edited')}</span>
                                )}
                                <span>{formatChatMessageTime(msg.createdAtMs, lang)}</span>
                                {isOwn && <Check className="w-3 h-3 opacity-80" />}
                              </div>
                            </>
                          )}
                        </div>

                        {/* Mobile tap-hint action trigger (for discoverability alongside tapping bubble) */}
                        {!msg.deleted && (
                          <div className="sm:hidden mt-0.5 flex items-center gap-2">
                            <button
                              type="button"
                              onClick={() => setActionSheetMsg(msg)}
                              aria-label={bi('অপশন', 'Options')}
                              className="px-2 py-0.5 text-[11px] font-semibold text-[#5B6B62] hover:text-[#14201A] cursor-pointer"
                            >
                              •••
                            </button>
                          </div>
                        )}

                        {/* Own latest message Seen Stats */}
                        {showSeenStats && myLatestSeenStats && (
                          <button
                            type="button"
                            onClick={() => setSeenModalOpen(true)}
                            className="mt-1 px-2 py-0.5 rounded-lg hover:bg-white text-[11px] font-semibold text-[#5B6B62] inline-flex items-center gap-1 tabular-nums cursor-pointer"
                          >
                            <Eye className="w-3 h-3 text-[#0B5D3B]" />
                            <span>
                              {myLatestSeenStats.seenCount > 0
                                ? bi(
                                    `দেখেছেন ${myLatestSeenStats.seenCount} জন`,
                                    `Seen by ${myLatestSeenStats.seenCount}`
                                  )
                                : bi('এখনো কেউ দেখেননি', 'Not seen yet')}
                            </span>
                          </button>
                        )}
                      </div>

                      {/* Desktop quick-actions right of incoming bubble */}
                      {!isOwn && !msg.deleted && (
                        <div className="hidden sm:flex items-center gap-0.5 opacity-0 group-hover:opacity-100 focus-within:opacity-100 transition-opacity mb-1">
                          {canSendNow && (
                            <button
                              type="button"
                              onClick={() => handleStartReply(msg)}
                              aria-label={bi('উত্তর দিন', 'Reply')}
                              className="w-8 h-8 rounded-lg hover:bg-white text-[#5B6B62] flex items-center justify-center cursor-pointer"
                            >
                              <Reply className="w-4 h-4" />
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => setActionSheetMsg(msg)}
                            aria-label={bi('আরও অপশন', 'More actions')}
                            className="w-8 h-8 rounded-lg hover:bg-white text-[#5B6B62] flex items-center justify-center cursor-pointer"
                          >
                            <MoreHorizontal className="w-4 h-4" />
                          </button>
                        </div>
                      )}
                    </div>
                  </React.Fragment>
                );
              })}

            {/* Pending Offline Messages */}
            {pendingOfflineMsgs.map((q) => {
              const isFailed = q.syncStatus === 'failed';
              return (
                <div key={q.id} className="flex justify-end">
                  <div className="max-w-[82%] sm:max-w-[74%] flex flex-col items-end gap-1">
                    <div
                      className={`rounded-2xl rounded-br-md px-3.5 py-2.5 shadow-soft break-words ${
                        isFailed
                          ? 'bg-[#FEF2F2] border border-[#DC2626]/35 text-[#14201A]'
                          : 'bg-[#0B5D3B]/80 text-white'
                      }`}
                    >
                      {q.replyPreview && (
                        <div className="mb-1.5 px-2.5 py-1 rounded-xl border-l-2 border-white/75 bg-white/15">
                          <div className="text-[11px] font-bold truncate">
                            {q.replyPreview.senderName}
                          </div>
                          <div className="text-xs text-white/80 line-clamp-1">
                            {q.replyPreview.textSnippet}
                          </div>
                        </div>
                      )}
                      <p className="text-sm leading-relaxed whitespace-pre-wrap break-words">
                        {q.text}
                      </p>
                      <div
                        className={`mt-1 flex items-center justify-end gap-1.5 text-[10px] font-semibold ${
                          isFailed ? 'text-[#DC2626]' : 'text-white/90'
                        }`}
                      >
                        {isFailed ? (
                          <AlertCircle className="w-3 h-3 shrink-0" />
                        ) : (
                          <Clock className="w-3 h-3 shrink-0" />
                        )}
                        <span>
                          {isFailed
                            ? t('offline.statusFailed')
                            : bi(
                                'অফলাইন — নেট এলে পাঠানো হবে',
                                'Offline — will send when online'
                              )}
                        </span>
                      </div>
                      {isFailed && q.lastError && (
                        <div className="mt-0.5 text-[10px] text-[#DC2626] text-right">
                          {q.lastError}
                        </div>
                      )}
                    </div>
                    <div className="flex items-center gap-2">
                      {isOnline && (
                        <button
                          type="button"
                          disabled={syncing}
                          onClick={() => void retryOfflineWrite(q.id)}
                          className="min-h-[30px] px-2.5 rounded-lg bg-[#0B5D3B] hover:bg-[#063D27] disabled:opacity-50 text-white text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer"
                        >
                          {retryingItemId === q.id ? (
                            <Loader2 className="w-3 h-3 animate-spin" />
                          ) : (
                            <RotateCcw className="w-3 h-3" />
                          )}
                          <span>{t('offline.retry')}</span>
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => discardOfflineWrite(q.id)}
                        className="text-[11px] font-semibold text-[#DC2626] hover:underline px-2 cursor-pointer"
                      >
                        {bi('বাতিল করুন', 'Cancel')}
                      </button>
                    </div>
                  </div>
                </div>
              );
            })}

            {/* Transient Failed Drafts with Retry */}
            {visibleFailedDrafts.map((d) => (
              <div key={d.clientId} className="flex justify-end">
                <div className="max-w-[82%] sm:max-w-[74%] flex flex-col items-end gap-1.5">
                  <div className="rounded-2xl rounded-br-md bg-[#FEF2F2] border border-[#DC2626]/35 text-[#14201A] px-3.5 py-2.5 shadow-soft break-words">
                    <p className="text-sm leading-relaxed whitespace-pre-wrap break-words">
                      {d.text}
                    </p>
                    <div className="mt-1.5 flex items-center gap-1.5 text-xs font-semibold text-[#DC2626]">
                      <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                      <span>{d.errorText}</span>
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => void handleRetryFailedDraft(d)}
                      className="min-h-[36px] px-3 rounded-xl bg-[#0B5D3B] text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
                    >
                      <RotateCcw className="w-3.5 h-3.5" />
                      <span>{bi('আবার চেষ্টা করুন', 'Retry')}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        setFailedDrafts((prev) =>
                          prev.filter((item) => item.clientId !== d.clientId)
                        )
                      }
                      className="min-h-[36px] px-3 rounded-xl border border-[#E3E9E4] bg-white text-xs font-semibold text-[#5B6B62] cursor-pointer"
                    >
                      {t('common.cancel')}
                    </button>
                  </div>
                </div>
              </div>
            ))}
          </div>
        </div>

        {/* Scroll To Bottom Floating Button */}
        {showScrollBottomBtn && (
          <button
            type="button"
            onClick={() => scrollToBottom('smooth')}
            aria-label={bi('সর্বশেষ মেসেজে যান', 'Scroll to bottom')}
            className="absolute right-4 bottom-4 z-20 min-w-[44px] min-h-[44px] px-3 rounded-full bg-white border border-[#E3E9E4] shadow-soft text-[#0B5D3B] flex items-center justify-center hover:bg-[#EAF4EE] transition-colors cursor-pointer"
          >
            <ArrowDown className="w-5 h-5" />
          </button>
        )}
      </div>

      {/* Bottom Composer */}
      <footer className="bg-white dark:bg-[#131F19] border-t border-[#E3E9E4] dark:border-[#24372D] shrink-0 pb-safe lg:pb-0">
        <div className="max-w-3xl lg:max-w-none mx-auto px-3 sm:px-4 py-2.5 relative">
          {/* @Mention Autocomplete Popover */}
          {mentionQuery !== null && filteredMentionCandidates.length > 0 && canSendNow && (
            <div
              role="listbox"
              aria-label={bi('সদস্য মেনশন করুন', 'Mention member')}
              className="absolute left-3 right-3 sm:left-4 sm:right-4 bottom-full mb-2 rounded-2xl bg-white border border-[#E3E9E4] shadow-soft max-h-56 overflow-y-auto divide-y divide-[#E3E9E4] z-30"
            >
              {filteredMentionCandidates.map((c) => (
                <button
                  key={c.uid}
                  type="button"
                  onClick={() => handleInsertMention(c)}
                  className="w-full min-h-[48px] px-3.5 py-2 flex items-center justify-between gap-2.5 text-left hover:bg-[#EAF4EE]/60 transition-colors cursor-pointer"
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    {c.photoURL ? (
                      <img
                        src={c.photoURL}
                        alt={c.name}
                        referrerPolicy="no-referrer"
                        className="w-7 h-7 rounded-full object-cover shrink-0"
                      />
                    ) : (
                      <span className="w-7 h-7 rounded-full bg-[#EAF4EE] text-[#0B5D3B] text-xs font-bold flex items-center justify-center shrink-0">
                        {getInitials(c.name)}
                      </span>
                    )}
                    <span className="text-sm font-bold text-[#14201A] truncate">
                      {c.name}
                    </span>
                  </div>
                  {c.role === 'manager' && (
                    <span className="rounded-full bg-[#FFF7ED] text-[#C2410C] px-2 py-0.5 text-[10px] font-bold shrink-0">
                      {t('role.manager')}
                    </span>
                  )}
                </button>
              ))}
            </div>
          )}

          {/* Reply or Edit Preview Strip */}
          {(replyTo || editingMsg) && (
            <div className="mb-2 rounded-xl bg-[#EAF4EE] dark:bg-[#172B21] border border-[#0B5D3B]/20 px-3 py-2 flex items-center justify-between gap-2">
              <div className="min-w-0">
                <div className="text-xs font-bold text-[#0B5D3B]">
                  {editingMsg
                    ? bi('মেসেজ এডিট করছেন', 'Editing message')
                    : bi(`${replyTo?.senderName}-কে উত্তর দিচ্ছেন`, `Replying to ${replyTo?.senderName}`)}
                </div>
                <div className="text-xs text-[#5B6B62] truncate">
                  {editingMsg
                    ? editingMsg.text
                    : replyTo
                      ? buildReplySnippet(replyTo)
                      : ''}
                </div>
              </div>
              <button
                type="button"
                onClick={() => {
                  setReplyTo(null);
                  if (editingMsg) {
                    setEditingMsg(null);
                    setDraftText('');
                    if (composerRef.current) composerRef.current.style.height = 'auto';
                  }
                }}
                aria-label={t('common.cancel')}
                className="w-8 h-8 rounded-lg hover:bg-white text-[#5B6B62] flex items-center justify-center shrink-0 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          )}

          {!canSendNow ? (
            <div className="min-h-[48px] rounded-xl bg-[#F7F8F5] border border-[#E3E9E4] px-4 py-2.5 flex items-center gap-2 text-xs sm:text-sm font-semibold text-[#5B6B62]">
              <Lock className="w-4 h-4 shrink-0 text-[#5B6B62]" />
              <span>
                {!chatSettings.chatEnabled
                  ? bi('চ্যাট বন্ধ আছে — নতুন মেসেজ পাঠানো যাবে না।', 'Chat is turned off by manager.')
                  : bi('শুধু ম্যানেজার এই চ্যাটে লিখতে পারবেন।', 'Only managers can send messages right now.')}
              </span>
            </div>
          ) : (
            <form onSubmit={handleSubmitMessage} className="space-y-1.5">
              <div className="flex items-end gap-2">
                {mentionCandidates.length > 0 && (
                  <button
                    type="button"
                    onClick={handleTriggerAtButton}
                    aria-label={bi('সদস্য মেনশন করুন', 'Mention member')}
                    title={bi('সদস্য মেনশন করুন (@)', 'Mention member (@)')}
                    className="w-12 h-12 rounded-xl bg-[#F7F8F5] border border-[#E3E9E4] hover:bg-[#EAF4EE] text-[#0B5D3B] flex items-center justify-center shrink-0 transition-colors cursor-pointer"
                  >
                    <AtSign className="w-5 h-5" />
                  </button>
                )}

                <textarea
                  ref={composerRef}
                  rows={1}
                  maxLength={CHAT_CONSTRAINTS.TEXT_MAX}
                  value={draftText}
                  onChange={handleDraftChange}
                  onKeyDown={handleComposerKeyDown}
                  placeholder={
                    editingMsg
                      ? bi('মেসেজ বদলান...', 'Edit message...')
                      : bi('মেসেজ লিখুন... (@ লিখে মেনশন করুন)', 'Write a message... (type @ to mention)')
                  }
                  disabled={sending}
                  className="flex-1 min-h-[48px] max-h-32 px-3.5 py-3 rounded-xl bg-[#F7F8F5] border border-[#E3E9E4] text-sm sm:text-base text-[#14201A] placeholder:text-[#5B6B62] focus:outline-none focus:bg-white focus:border-[#0B5D3B] focus:ring-2 focus:ring-[#0B5D3B]/15 resize-none leading-snug"
                />

                <button
                  type="submit"
                  disabled={sending || !draftText.trim()}
                  aria-label={editingMsg ? t('common.save') : bi('পাঠান', 'Send')}
                  className="w-12 h-12 rounded-xl bg-[#0B5D3B] hover:bg-[#063D27] text-white flex items-center justify-center shrink-0 transition-colors disabled:opacity-45 cursor-pointer"
                >
                  {sending ? (
                    <Loader2 className="w-5 h-5 animate-spin" />
                  ) : editingMsg ? (
                    <Check className="w-5 h-5" />
                  ) : (
                    <Send className="w-5 h-5" />
                  )}
                </button>
              </div>

              {/* Honest Image-Storage Notice + Optional Length Counter */}
              <div className="flex items-center justify-between gap-2 px-1 text-[11px] text-[#5B6B62]">
                <span className="inline-flex items-center gap-1">
                  <ImageOff className="w-3 h-3 shrink-0" />
                  <span>
                    {bi(
                      'শুধু টেক্সট চ্যাট (ছবি আপলোডের স্টোরেজ সেটআপ নেই)',
                      'Text only (image storage not provisioned)'
                    )}
                  </span>
                </span>
                {draftText.length > CHAT_CONSTRAINTS.TEXT_MAX - 250 && (
                  <span className="tabular-nums font-semibold">
                    {draftText.length}/{CHAT_CONSTRAINTS.TEXT_MAX}
                  </span>
                )}
              </div>
            </form>
          )}
        </div>
      </footer>
        </section>
      </div>

      {/* Message Action Bottom Sheet */}
      {actionSheetMsg && !actionSheetMsg.deleted && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={bi('মেসেজ অপশন', 'Message options')}
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-[#14201A]/45 backdrop-blur-[2px] p-0 sm:p-4"
          onClick={(e) => {
            if (e.target === e.currentTarget) setActionSheetMsg(null);
          }}
        >
          <div className="w-full sm:max-w-sm rounded-t-3xl sm:rounded-2xl bg-white border border-[#E3E9E4] shadow-soft overflow-hidden pb-safe">
            <div className="px-5 py-3.5 border-b border-[#E3E9E4] flex items-center justify-between gap-2">
              <div className="min-w-0">
                <div className="text-sm font-bold text-[#14201A] truncate">
                  {actionSheetMsg.senderName}
                </div>
                <div className="text-xs text-[#5B6B62] truncate">
                  {buildReplySnippet(actionSheetMsg)}
                </div>
              </div>
              <button
                type="button"
                onClick={() => setActionSheetMsg(null)}
                aria-label={t('common.close')}
                className="w-9 h-9 rounded-xl hover:bg-[#F7F8F5] text-[#5B6B62] flex items-center justify-center shrink-0 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="divide-y divide-[#E3E9E4]">
              {canSendNow && (
                <button
                  type="button"
                  onClick={() => handleStartReply(actionSheetMsg)}
                  className="w-full min-h-[52px] px-5 flex items-center gap-3 text-sm font-bold text-[#14201A] hover:bg-[#F7F8F5] text-left cursor-pointer"
                >
                  <Reply className="w-5 h-5 text-[#0B5D3B]" />
                  <span>{bi('উত্তর দিন (Reply)', 'Reply')}</span>
                </button>
              )}

              <button
                type="button"
                onClick={() => {
                  void handleCopyMessage(actionSheetMsg);
                  setActionSheetMsg(null);
                }}
                className="w-full min-h-[52px] px-5 flex items-center gap-3 text-sm font-bold text-[#14201A] hover:bg-[#F7F8F5] text-left cursor-pointer"
              >
                <Copy className="w-5 h-5 text-[#5B6B62]" />
                <span>{bi('কপি করুন', 'Copy text')}</span>
              </button>

              {canEditChatMessage(actionSheetMsg, user.uid, nowMs) && (
                <button
                  type="button"
                  onClick={() => handleStartEdit(actionSheetMsg)}
                  className="w-full min-h-[52px] px-5 flex items-center gap-3 text-sm font-bold text-[#14201A] hover:bg-[#F7F8F5] text-left cursor-pointer"
                >
                  <Pencil className="w-5 h-5 text-[#0B5D3B]" />
                  <span>{bi('এডিট করুন (১৫ মিনিটের মধ্যে)', 'Edit (within 15 min)')}</span>
                </button>
              )}

              {isActiveManager && (
                <button
                  type="button"
                  disabled={pinningId === actionSheetMsg.id || !isOnline}
                  onClick={() => void handlePinRequest(actionSheetMsg)}
                  className="w-full min-h-[52px] px-5 flex items-center gap-3 text-sm font-bold text-[#14201A] hover:bg-[#F7F8F5] text-left cursor-pointer disabled:opacity-50"
                >
                  {actionSheetMsg.pinned ? (
                    <PinOff className="w-5 h-5 text-[#F97316]" />
                  ) : (
                    <Pin className="w-5 h-5 text-[#0B5D3B]" />
                  )}
                  <span>
                    {actionSheetMsg.pinned
                      ? bi('পিন সরান', 'Unpin message')
                      : bi('উপরে পিন করুন', 'Pin message')}
                  </span>
                </button>
              )}

              {canDeleteChatMessage(actionSheetMsg, user.uid, isActiveManager) && (
                <button
                  type="button"
                  disabled={!isOnline}
                  onClick={() => {
                    if (!isOnline) {
                      showToast(t('common.offlineDisabled'), 'error');
                      return;
                    }
                    setDeleteConfirmMsg(actionSheetMsg);
                    setActionSheetMsg(null);
                  }}
                  className="w-full min-h-[52px] px-5 flex items-center gap-3 text-sm font-bold text-[#DC2626] hover:bg-[#FEF2F2] text-left cursor-pointer disabled:opacity-50"
                >
                  <Trash2 className="w-5 h-5" />
                  <span>{bi('মুছে ফেলুন', 'Delete message')}</span>
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Soft Delete Confirmation Modal */}
      {deleteConfirmMsg && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="chat-delete-title"
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-[#14201A]/45 backdrop-blur-[2px] p-0 sm:p-4"
          onClick={(e) => {
            if (e.target === e.currentTarget && !deleting) setDeleteConfirmMsg(null);
          }}
        >
          <div className="w-full sm:max-w-sm rounded-t-3xl sm:rounded-2xl bg-white border border-[#E3E9E4] shadow-soft p-6 pb-8 sm:p-6 space-y-4">
            <h3 id="chat-delete-title" className="text-lg font-bold text-[#14201A]">
              {bi('এই মেসেজটি মুছে ফেলবেন?', 'Delete this message?')}
            </h3>
            <p className="text-sm text-[#5B6B62] leading-relaxed">
              {bi(
                'মুছে ফেললে মেসেজের লেখা সবার জন্য সরিয়ে দেওয়া হবে এবং “মেসেজটি মুছে ফেলা হয়েছে” দেখাবে।',
                'This will remove the message text for everyone and show “This message was deleted”.'
              )}
            </p>
            <div className="flex flex-col sm:flex-row gap-2.5 pt-1">
              <button
                type="button"
                disabled={deleting}
                onClick={() => void handleConfirmDeleteMessage()}
                className="flex-1 min-h-[48px] px-4 rounded-xl bg-[#DC2626] hover:bg-[#B91C1C] text-white font-bold text-base inline-flex items-center justify-center gap-2 transition-colors disabled:opacity-60 cursor-pointer"
              >
                {deleting && <Loader2 className="w-4 h-4 animate-spin" />}
                <span>{bi('মুছে ফেলুন', 'Delete')}</span>
              </button>
              <button
                type="button"
                disabled={deleting}
                onClick={() => setDeleteConfirmMsg(null)}
                className="flex-1 min-h-[48px] px-4 rounded-xl border border-[#E3E9E4] hover:bg-[#F7F8F5] text-[#14201A] font-semibold text-base transition-colors cursor-pointer"
              >
                {t('common.cancel')}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Replace Oldest Pinned Message Confirmation Modal */}
      {pinReplaceTarget && pinnedMessages.length >= CHAT_CONSTRAINTS.MAX_PINNED && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="chat-pin-replace-title"
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-[#14201A]/45 backdrop-blur-[2px] p-0 sm:p-4"
          onClick={(e) => {
            if (e.target === e.currentTarget && !pinningId) setPinReplaceTarget(null);
          }}
        >
          <div className="w-full sm:max-w-md rounded-t-3xl sm:rounded-2xl bg-white border border-[#E3E9E4] shadow-soft p-6 pb-8 sm:p-6 space-y-4">
            <h3 id="chat-pin-replace-title" className="text-lg font-bold text-[#14201A]">
              {bi(
                'সর্বোচ্চ ৩টি মেসেজ পিন করা যায়',
                'Maximum 3 pinned messages reached'
              )}
            </h3>
            <p className="text-sm text-[#5B6B62] leading-relaxed">
              {bi(
                'নতুন মেসেজটি পিন করতে সবচেয়ে পুরনো পিন করা মেসেজটি আনপিন করা হবে:',
                'To pin this message, the oldest pinned message will be unpinned:'
              )}
            </p>
            <div className="rounded-xl bg-[#F7F8F5] border border-[#E3E9E4] p-3">
              <div className="text-xs font-bold text-[#0B5D3B]">
                {pinnedMessages[0].senderName}
              </div>
              <p className="text-xs sm:text-sm text-[#14201A] line-clamp-2 mt-0.5">
                {pinnedMessages[0].text}
              </p>
            </div>
            <div className="flex flex-col sm:flex-row gap-2.5 pt-1">
              <button
                type="button"
                disabled={pinningId !== null}
                onClick={() =>
                  void handlePinRequest(pinReplaceTarget, pinnedMessages[0].id)
                }
                className="flex-1 min-h-[48px] px-4 rounded-xl bg-[#0B5D3B] hover:bg-[#063D27] text-white font-bold text-base inline-flex items-center justify-center gap-2 transition-colors disabled:opacity-60 cursor-pointer"
              >
                {pinningId && <Loader2 className="w-4 h-4 animate-spin" />}
                <span>{bi('পুরনো সরিয়ে পিন করুন', 'Replace oldest pin')}</span>
              </button>
              <button
                type="button"
                disabled={pinningId !== null}
                onClick={() => setPinReplaceTarget(null)}
                className="flex-1 min-h-[48px] px-4 rounded-xl border border-[#E3E9E4] hover:bg-[#F7F8F5] text-[#14201A] font-semibold text-base transition-colors cursor-pointer"
              >
                {t('common.cancel')}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Pinned Older Message Viewer Modal */}
      {pinnedViewerMsg && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-[#14201A]/45 backdrop-blur-[2px] p-0 sm:p-4"
          onClick={(e) => {
            if (e.target === e.currentTarget) setPinnedViewerMsg(null);
          }}
        >
          <div className="w-full sm:max-w-md rounded-t-3xl sm:rounded-2xl bg-white border border-[#E3E9E4] shadow-soft p-5 sm:p-6 space-y-3">
            <div className="flex items-center justify-between gap-2 pb-2 border-b border-[#E3E9E4]">
              <div className="flex items-center gap-2 text-sm font-bold text-[#0B5D3B]">
                <Pin className="w-4 h-4" />
                <span>{pinnedViewerMsg.senderName}</span>
              </div>
              <button
                type="button"
                onClick={() => setPinnedViewerMsg(null)}
                aria-label={t('common.close')}
                className="w-9 h-9 rounded-xl hover:bg-[#F7F8F5] text-[#5B6B62] flex items-center justify-center cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <p className="text-sm sm:text-[15px] text-[#14201A] whitespace-pre-wrap break-words leading-relaxed">
              {pinnedViewerMsg.deleted
                ? bi('মেসেজটি মুছে ফেলা হয়েছে', 'This message was deleted')
                : pinnedViewerMsg.text}
            </p>
            <div className="text-xs text-[#5B6B62] tabular-nums">
              {formatChatDayLabel(
                getChatMessageDhakaYMD(pinnedViewerMsg, todayYMD),
                lang,
                todayYMD
              )}{' '}
              · {formatChatMessageTime(pinnedViewerMsg.createdAtMs, lang)}
            </div>
          </div>
        </div>
      )}

      {/* Seen-By Modal (Own Latest Message) */}
      {seenModalOpen && myLatestSeenStats && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="chat-seen-modal-title"
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-[#14201A]/45 backdrop-blur-[2px] p-0 sm:p-4"
          onClick={(e) => {
            if (e.target === e.currentTarget) setSeenModalOpen(false);
          }}
        >
          <div className="w-full sm:max-w-md max-h-[78dvh] flex flex-col rounded-t-3xl sm:rounded-2xl bg-white border border-[#E3E9E4] shadow-soft overflow-hidden">
            <div className="px-5 py-4 border-b border-[#E3E9E4] flex items-center justify-between gap-2">
              <h3 id="chat-seen-modal-title" className="text-base font-bold text-[#14201A]">
                {bi('কারা দেখেছেন', 'Seen by')}
              </h3>
              <button
                type="button"
                onClick={() => setSeenModalOpen(false)}
                aria-label={t('common.close')}
                className="w-9 h-9 rounded-xl hover:bg-[#F7F8F5] text-[#5B6B62] flex items-center justify-center cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="p-5 overflow-y-auto space-y-2.5">
              {myLatestSeenStats.seenMembers.length === 0 ? (
                <p className="text-sm text-[#5B6B62] text-center py-4">
                  {bi('এখনো কেউ মেসেজটি দেখেননি।', 'No one has read this message yet.')}
                </p>
              ) : (
                myLatestSeenStats.seenMembers.map((m) => (
                  <div
                    key={m.id}
                    className="flex items-center justify-between gap-2.5 rounded-xl bg-[#EAF4EE]/60 px-3 py-2.5"
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      {m.photoURL ? (
                        <img
                          src={m.photoURL}
                          alt={m.name}
                          referrerPolicy="no-referrer"
                          className="w-8 h-8 rounded-full object-cover shrink-0"
                        />
                      ) : (
                        <span className="w-8 h-8 rounded-full bg-[#0B5D3B] text-white text-xs font-bold flex items-center justify-center shrink-0">
                          {getInitials(m.name)}
                        </span>
                      )}
                      <span className="text-sm font-semibold text-[#14201A] truncate">
                        {m.name}
                      </span>
                    </div>
                    <CheckCheck className="w-4 h-4 text-[#0B5D3B] shrink-0" />
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}

      {/* Chat Settings / Info Modal */}
      {settingsModalOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="chat-settings-title"
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-[#14201A]/45 backdrop-blur-[2px] p-0 sm:p-4"
          onClick={(e) => {
            if (e.target === e.currentTarget && !savingSettings) setSettingsModalOpen(false);
          }}
        >
          <div className="w-full sm:max-w-md rounded-t-3xl sm:rounded-2xl bg-white border border-[#E3E9E4] shadow-soft p-5 sm:p-6 space-y-4">
            <div className="flex items-center justify-between gap-2 pb-3 border-b border-[#E3E9E4]">
              <h2 id="chat-settings-title" className="text-lg font-bold text-[#14201A]">
                {bi('মেস চ্যাট সেটিংস', 'Mess Chat settings')}
              </h2>
              <button
                type="button"
                disabled={savingSettings}
                onClick={() => setSettingsModalOpen(false)}
                aria-label={t('common.close')}
                className="w-9 h-9 rounded-xl hover:bg-[#F7F8F5] text-[#5B6B62] flex items-center justify-center cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {isActiveManager ? (
              <form onSubmit={handleSaveSettings} className="space-y-4">
                <div className="rounded-xl bg-[#F7F8F5] border border-[#E3E9E4] px-4 py-3 flex items-center justify-between gap-3">
                  <div>
                    <div className="text-sm font-bold text-[#14201A]">
                      {bi('চ্যাট চালু রাখুন', 'Enable Mess Chat')}
                    </div>
                    <div className="text-xs text-[#5B6B62]">
                      {bi(
                        'বন্ধ করলে কেউ নতুন মেসেজ পাঠাতে পারবে না',
                        'When off, no one can send new messages'
                      )}
                    </div>
                  </div>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={settingsEnabledInput}
                    disabled={savingSettings}
                    onClick={() => setSettingsEnabledInput((v) => !v)}
                    className={`relative w-12 h-7 rounded-full transition-colors shrink-0 cursor-pointer ${
                      settingsEnabledInput ? 'bg-[#0B5D3B]' : 'bg-[#CBD5CF]'
                    }`}
                  >
                    <span
                      className={`absolute top-0.5 left-0.5 w-6 h-6 rounded-full bg-white shadow-sm transition-transform ${
                        settingsEnabledInput ? 'translate-x-5' : 'translate-x-0'
                      }`}
                    />
                  </button>
                </div>

                <div className="rounded-xl bg-[#F7F8F5] border border-[#E3E9E4] px-4 py-3 flex items-center justify-between gap-3">
                  <div>
                    <div className="text-sm font-bold text-[#14201A]">
                      {bi('শুধু ম্যানেজার লিখবেন', 'Manager-only mode')}
                    </div>
                    <div className="text-xs text-[#5B6B62]">
                      {bi(
                        'চালু থাকলে সদস্যরা শুধু পড়তে পারবেন',
                        'Members can read only; only managers can post'
                      )}
                    </div>
                  </div>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={settingsManagerOnlyInput}
                    disabled={savingSettings || !settingsEnabledInput}
                    onClick={() => setSettingsManagerOnlyInput((v) => !v)}
                    className={`relative w-12 h-7 rounded-full transition-colors shrink-0 cursor-pointer disabled:opacity-50 ${
                      settingsManagerOnlyInput ? 'bg-[#0B5D3B]' : 'bg-[#CBD5CF]'
                    }`}
                  >
                    <span
                      className={`absolute top-0.5 left-0.5 w-6 h-6 rounded-full bg-white shadow-sm transition-transform ${
                        settingsManagerOnlyInput ? 'translate-x-5' : 'translate-x-0'
                      }`}
                    />
                  </button>
                </div>

                <div className="flex flex-col sm:flex-row gap-2.5 pt-1">
                  <button
                    type="submit"
                    disabled={savingSettings || !isOnline}
                    className="flex-1 min-h-[48px] px-4 rounded-xl bg-[#0B5D3B] hover:bg-[#063D27] text-white font-bold text-base inline-flex items-center justify-center gap-2 transition-colors disabled:opacity-60 cursor-pointer"
                  >
                    {savingSettings && <Loader2 className="w-4 h-4 animate-spin" />}
                    <span>{t('common.save')}</span>
                  </button>
                  <button
                    type="button"
                    disabled={savingSettings}
                    onClick={() => setSettingsModalOpen(false)}
                    className="flex-1 min-h-[48px] px-4 rounded-xl border border-[#E3E9E4] hover:bg-[#F7F8F5] text-[#14201A] font-semibold text-base transition-colors cursor-pointer"
                  >
                    {t('common.cancel')}
                  </button>
                </div>
              </form>
            ) : (
              <div className="space-y-3 text-sm">
                <div className="rounded-xl bg-[#F7F8F5] border border-[#E3E9E4] p-3.5 space-y-1.5">
                  <div className="font-bold text-[#14201A]">
                    {chatSettings.chatEnabled
                      ? chatSettings.chatManagerOnly
                        ? bi('শুধু ম্যানেজার লিখতে পারবেন', 'Manager-only mode')
                        : bi('সক্রিয় সদস্যরা সবাই লিখতে পারবেন', 'Open to all active members')
                      : bi('চ্যাট বন্ধ আছে', 'Chat disabled')}
                  </div>
                  <p className="text-xs text-[#5B6B62]">
                    {bi(
                      'শুধুমাত্র বর্তমান সক্রিয় অ্যাপ সদস্যরা চ্যাটে অংশ নিতে পারেন।',
                      'Only active app members of this mess can participate.'
                    )}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setSettingsModalOpen(false)}
                  className="w-full min-h-[48px] rounded-xl bg-[#0B5D3B] text-white font-bold text-sm cursor-pointer"
                >
                  {t('common.close')}
                </button>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
