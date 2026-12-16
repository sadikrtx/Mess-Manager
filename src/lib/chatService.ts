import {
  collection,
  doc,
  getDoc,
  getDocs,
  limit,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  startAfter,
  Timestamp,
  updateDoc,
  where,
  writeBatch,
  type QueryDocumentSnapshot,
  type Unsubscribe,
} from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from './firebase';
import { appendAuditLog } from './auditService';
import {
  CHAT_CONSTRAINTS,
  computeChatUnreadSummary,
  normalizeMessChatSettings,
  sortChatMessagesAsc,
  type ChatMessage,
  type ChatReadCursor,
  type ChatReplyPreview,
  type ChatUnreadSummary,
  type MessChatSettings,
} from './chatEngine';
import { updateMessChatSettings, type MessMember } from './messService';
import { notifyChatMentions } from './notificationService';

function toMillisSafe(ts: unknown): number {
  if (ts && typeof (ts as Timestamp).toMillis === 'function') {
    return (ts as Timestamp).toMillis();
  }
  return 0;
}

export function normalizeChatMessageDoc(
  docId: string,
  messIdFallback: string,
  raw: Record<string, unknown>
): ChatMessage {
  const deleted = raw.deleted === true;
  const rawReply =
    !deleted && raw.replyPreview && typeof raw.replyPreview === 'object'
      ? (raw.replyPreview as Record<string, unknown>)
      : null;
  const replyPreview: ChatReplyPreview | null =
    rawReply &&
    typeof rawReply.senderName === 'string' &&
    typeof rawReply.textSnippet === 'string'
      ? {
          senderName: rawReply.senderName,
          textSnippet: rawReply.textSnippet,
        }
      : null;

  const createdAt = (raw.createdAt as Timestamp | null | undefined) ?? null;
  const pinnedAt = (raw.pinnedAt as Timestamp | null | undefined) ?? null;
  const editedAt = (raw.editedAt as Timestamp | null | undefined) ?? null;
  const deletedAt = (raw.deletedAt as Timestamp | null | undefined) ?? null;

  return {
    id: docId,
    messId:
      typeof raw.messId === 'string' && raw.messId
        ? raw.messId
        : messIdFallback,
    senderId: String(raw.senderId ?? ''),
    senderName: String(raw.senderName ?? 'সদস্য'),
    // Defense-in-depth: deleted message content is NEVER surfaced even if present
    text: deleted ? '' : String(raw.text ?? ''),
    imageUrl:
      !deleted &&
      typeof raw.imageUrl === 'string' &&
      raw.imageUrl.startsWith('https://')
        ? raw.imageUrl
        : null,
    replyToId:
      typeof raw.replyToId === 'string' && raw.replyToId
        ? raw.replyToId
        : null,
    replyPreview,
    mentions:
      !deleted && Array.isArray(raw.mentions)
        ? raw.mentions
            .filter((x): x is string => typeof x === 'string' && x.length > 0)
            .slice(0, CHAT_CONSTRAINTS.MAX_MENTIONS)
        : [],
    pinned: !deleted && raw.pinned === true,
    pinnedBy:
      !deleted && typeof raw.pinnedBy === 'string' && raw.pinnedBy
        ? raw.pinnedBy
        : null,
    pinnedAt,
    pinnedAtMs: toMillisSafe(pinnedAt),
    editedAt,
    editedAtMs: toMillisSafe(editedAt),
    deleted,
    deletedBy:
      deleted && typeof raw.deletedBy === 'string' && raw.deletedBy
        ? raw.deletedBy
        : null,
    deletedAt,
    deletedAtMs: toMillisSafe(deletedAt),
    createdAt,
    createdAtMs: toMillisSafe(createdAt),
  };
}

export function normalizeChatReadDoc(
  docId: string,
  messIdFallback: string,
  raw: Record<string, unknown>
): ChatReadCursor {
  const lastReadAt = (raw.lastReadAt as Timestamp | null | undefined) ?? null;
  return {
    memberId:
      typeof raw.memberId === 'string' && raw.memberId ? raw.memberId : docId,
    messId:
      typeof raw.messId === 'string' && raw.messId ? raw.messId : messIdFallback,
    uid: typeof raw.uid === 'string' && raw.uid ? raw.uid : docId,
    lastReadAt,
    lastReadAtMs: toMillisSafe(lastReadAt),
    lastReadMessageId:
      typeof raw.lastReadMessageId === 'string' && raw.lastReadMessageId
        ? raw.lastReadMessageId
        : null,
  };
}

export function subscribeLatestChatMessages(params: {
  messId: string;
  onData: (result: {
    messages: ChatMessage[];
    hasMore: boolean;
    oldestDoc: QueryDocumentSnapshot | null;
  }) => void;
  onError?: (err: unknown) => void;
}): Unsubscribe {
  const q = query(
    collection(db, 'messes', params.messId, 'chatMessages'),
    orderBy('createdAt', 'desc'),
    limit(CHAT_CONSTRAINTS.PAGE_SIZE)
  );
  return onSnapshot(
    q,
    (snap) => {
      const list = snap.docs.map((d) =>
        normalizeChatMessageDoc(
          d.id,
          params.messId,
          d.data() as Record<string, unknown>
        )
      );
      const oldestDoc =
        snap.docs.length > 0 ? snap.docs[snap.docs.length - 1] : null;
      params.onData({
        messages: sortChatMessagesAsc(list),
        hasMore: snap.docs.length >= CHAT_CONSTRAINTS.PAGE_SIZE,
        oldestDoc,
      });
    },
    (err) => {
      if (params.onError) params.onError(err);
    }
  );
}

export async function fetchOlderChatMessages(params: {
  messId: string;
  beforeDoc: QueryDocumentSnapshot;
}): Promise<{
  messages: ChatMessage[];
  hasMore: boolean;
  oldestDoc: QueryDocumentSnapshot | null;
}> {
  const path = `messes/${params.messId}/chatMessages`;
  try {
    const q = query(
      collection(db, 'messes', params.messId, 'chatMessages'),
      orderBy('createdAt', 'desc'),
      startAfter(params.beforeDoc),
      limit(CHAT_CONSTRAINTS.PAGE_SIZE)
    );
    const snap = await getDocs(q);
    const list = snap.docs.map((d) =>
      normalizeChatMessageDoc(
        d.id,
        params.messId,
        d.data() as Record<string, unknown>
      )
    );
    const oldestDoc =
      snap.docs.length > 0 ? snap.docs[snap.docs.length - 1] : null;
    return {
      messages: sortChatMessagesAsc(list),
      hasMore: snap.docs.length >= CHAT_CONSTRAINTS.PAGE_SIZE,
      oldestDoc,
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function fetchChatMessageById(params: {
  messId: string;
  messageId: string;
}): Promise<ChatMessage | null> {
  try {
    const snap = await getDoc(
      doc(db, 'messes', params.messId, 'chatMessages', params.messageId)
    );
    if (!snap.exists()) return null;
    return normalizeChatMessageDoc(
      snap.id,
      params.messId,
      snap.data() as Record<string, unknown>
    );
  } catch {
    return null;
  }
}

export function subscribePinnedChatMessages(params: {
  messId: string;
  onData: (pinned: ChatMessage[]) => void;
  onError?: (err: unknown) => void;
}): Unsubscribe {
  const q = query(
    collection(db, 'messes', params.messId, 'chatMessages'),
    where('pinned', '==', true),
    limit(10)
  );
  return onSnapshot(
    q,
    (snap) => {
      const list = snap.docs
        .map((d) =>
          normalizeChatMessageDoc(
            d.id,
            params.messId,
            d.data() as Record<string, unknown>
          )
        )
        .filter((m) => m.pinned && !m.deleted)
        .sort((a, b) => {
          const pa = a.pinnedAtMs || a.createdAtMs || 0;
          const pb = b.pinnedAtMs || b.createdAtMs || 0;
          if (pa !== pb) return pa - pb;
          return a.id.localeCompare(b.id);
        });
      params.onData(list);
    },
    (err) => {
      if (params.onError) params.onError(err);
    }
  );
}

export function subscribeMessChatReads(params: {
  messId: string;
  onData: (reads: ChatReadCursor[]) => void;
  onError?: (err: unknown) => void;
}): Unsubscribe {
  const q = query(
    collection(db, 'messes', params.messId, 'chatReads'),
    limit(200)
  );
  return onSnapshot(
    q,
    (snap) => {
      params.onData(
        snap.docs.map((d) =>
          normalizeChatReadDoc(
            d.id,
            params.messId,
            d.data() as Record<string, unknown>
          )
        )
      );
    },
    (err) => {
      if (params.onError) params.onError(err);
    }
  );
}

export function subscribeMessChatSettings(params: {
  messId: string;
  onData: (settings: MessChatSettings) => void;
}): Unsubscribe {
  return onSnapshot(
    doc(db, 'messes', params.messId),
    (snap) => {
      if (!snap.exists()) return;
      const data = snap.data() as Record<string, unknown>;
      params.onData(
        normalizeMessChatSettings({
          chatEnabled: data.chatEnabled,
          chatManagerOnly: data.chatManagerOnly,
        })
      );
    },
    () => {
      // Ignore transient listener errors
    }
  );
}

export function subscribeChatUnreadSummary(params: {
  messId: string;
  myUid: string;
  isLeft: boolean;
  onData: (summary: ChatUnreadSummary) => void;
}): Unsubscribe {
  if (!params.messId || !params.myUid || params.isLeft) {
    params.onData({
      ready: true,
      unreadCount: 0,
      hasMoreThanLimit: false,
      firstUnreadMessageId: null,
      lastReadAtMs: 0,
    });
    return () => {};
  }

  let readReady = false;
  let msgsReady = false;
  let lastReadAtMs = 0;
  let lastReadMessageId: string | null = null;
  let latestMessages: ChatMessage[] = [];

  const emit = () => {
    if (!readReady || !msgsReady) {
      return;
    }
    const computed = computeChatUnreadSummary({
      messages: latestMessages,
      lastReadAtMs,
      lastReadMessageId,
      viewerUid: params.messId ? params.myUid : '',
    });
    params.onData({
      ready: true,
      ...computed,
    });
  };

  const unsubRead = onSnapshot(
    doc(db, 'messes', params.messId, 'chatReads', params.myUid),
    (snap) => {
      readReady = true;
      if (snap.exists()) {
        const parsed = normalizeChatReadDoc(
          snap.id,
          params.messId,
          snap.data() as Record<string, unknown>
        );
        lastReadAtMs = parsed.lastReadAtMs;
        lastReadMessageId = parsed.lastReadMessageId;
      } else {
        lastReadAtMs = 0;
        lastReadMessageId = null;
      }
      emit();
    },
    () => {
      readReady = true;
      emit();
    }
  );

  const unsubMsgs = onSnapshot(
    query(
      collection(db, 'messes', params.messId, 'chatMessages'),
      orderBy('createdAt', 'desc'),
      limit(CHAT_CONSTRAINTS.PAGE_SIZE)
    ),
    (snap) => {
      msgsReady = true;
      latestMessages = snap.docs.map((d) =>
        normalizeChatMessageDoc(
          d.id,
          params.messId,
          d.data() as Record<string, unknown>
        )
      );
      emit();
    },
    () => {
      msgsReady = true;
      emit();
    }
  );

  return () => {
    unsubRead();
    unsubMsgs();
  };
}

export async function markMessChatRead(params: {
  messId: string;
  uid: string;
  lastReadMessageId: string | null;
}): Promise<void> {
  if (!params.messId || !params.uid) return;
  try {
    await setDoc(doc(db, 'messes', params.messId, 'chatReads', params.uid), {
      messId: params.messId,
      memberId: params.uid,
      uid: params.uid,
      lastReadAt: serverTimestamp(),
      lastReadMessageId: params.lastReadMessageId,
    });
  } catch {
    // Best-effort read marker; ignore transient network/permission errors
  }
}

export async function sendChatMessage(params: {
  clientId?: string;
  messId: string;
  messName: string;
  senderId: string;
  senderName: string;
  text: string;
  replyToId: string | null;
  replyPreview: ChatReplyPreview | null;
  mentions: string[];
  members: ReadonlyArray<MessMember>;
}): Promise<string> {
  const cleanText = params.text.trim().slice(0, CHAT_CONSTRAINTS.TEXT_MAX);
  if (!cleanText) {
    throw new Error('মেসেজ লিখুন।');
  }
  const cleanSenderName =
    params.senderName.trim().slice(0, CHAT_CONSTRAINTS.SENDER_NAME_MAX) ||
    'সদস্য';
  const cleanMentions = Array.from(new Set(params.mentions))
    .filter((u) => Boolean(u) && u !== params.senderId)
    .slice(0, CHAT_CONSTRAINTS.MAX_MENTIONS);

  const ref = params.clientId
    ? doc(db, 'messes', params.messId, 'chatMessages', params.clientId)
    : doc(collection(db, 'messes', params.messId, 'chatMessages'));
  const path = `messes/${params.messId}/chatMessages/${ref.id}`;

  try {
    await setDoc(ref, {
      messId: params.messId,
      senderId: params.senderId,
      senderName: cleanSenderName,
      text: cleanText,
      imageUrl: null,
      replyToId: params.replyToId || null,
      replyPreview:
        params.replyToId && params.replyPreview
          ? {
              senderName: params.replyPreview.senderName.slice(
                0,
                CHAT_CONSTRAINTS.SENDER_NAME_MAX
              ),
              textSnippet: params.replyPreview.textSnippet.slice(
                0,
                CHAT_CONSTRAINTS.REPLY_SNIPPET_MAX
              ),
            }
          : null,
      mentions: cleanMentions,
      pinned: false,
      pinnedBy: null,
      pinnedAt: null,
      editedAt: null,
      deleted: false,
      deletedBy: null,
      deletedAt: null,
      createdAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }

  if (cleanMentions.length > 0) {
    void notifyChatMentions({
      messId: params.messId,
      messName: params.messName,
      messageId: ref.id,
      actorUid: params.senderId,
      actorName: cleanSenderName,
      text: cleanText,
      mentionedUids: cleanMentions,
      members: params.members,
    });
  }

  return ref.id;
}

export async function editChatMessage(params: {
  messId: string;
  messageId: string;
  text: string;
  mentions: string[];
}): Promise<void> {
  const cleanText = params.text.trim().slice(0, CHAT_CONSTRAINTS.TEXT_MAX);
  if (!cleanText) {
    throw new Error('মেসেজ খালি রাখা যাবে না।');
  }
  const cleanMentions = Array.from(new Set(params.mentions)).slice(
    0,
    CHAT_CONSTRAINTS.MAX_MENTIONS
  );
  const path = `messes/${params.messId}/chatMessages/${params.messageId}`;
  try {
    await updateDoc(doc(db, 'messes', params.messId, 'chatMessages', params.messageId), {
      text: cleanText,
      mentions: cleanMentions,
      editedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function softDeleteChatMessage(params: {
  messId: string;
  message: ChatMessage;
  actorUid: string;
  actorName: string;
  isManager: boolean;
}): Promise<void> {
  const path = `messes/${params.messId}/chatMessages/${params.message.id}`;
  try {
    await updateDoc(
      doc(db, 'messes', params.messId, 'chatMessages', params.message.id),
      {
        deleted: true,
        deletedBy: params.actorUid,
        deletedAt: serverTimestamp(),
        text: '',
        imageUrl: null,
        mentions: [],
        replyPreview: null,
        pinned: false,
        pinnedBy: null,
        pinnedAt: null,
      }
    );
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }

  // Audit log when manager removes a message (NEVER log deleted text!)
  if (params.isManager) {
    const own = params.message.senderId === params.actorUid;
    void appendAuditLog(params.messId, {
      actorUid: params.actorUid,
      actorName: params.actorName,
      actorRole: 'manager',
      type: 'chat',
      memberId: own ? null : params.message.senderId,
      text: own
        ? 'চ্যাটে নিজের একটি মেসেজ মুছেছেন'
        : `চ্যাটে ${params.message.senderName}-এর একটি মেসেজ মুছেছেন`,
      before: null,
      after: 'মেসেজ মুছে ফেলা হয়েছে',
    });
  }
}

export async function togglePinChatMessage(params: {
  messId: string;
  message: ChatMessage;
  nextPinned: boolean;
  actorUid: string;
  actorName: string;
  unpinOldestMessageId?: string | null;
}): Promise<void> {
  const path = `messes/${params.messId}/chatMessages/${params.message.id}`;
  const batch = writeBatch(db);

  if (params.nextPinned && params.unpinOldestMessageId) {
    batch.update(
      doc(db, 'messes', params.messId, 'chatMessages', params.unpinOldestMessageId),
      {
        pinned: false,
        pinnedBy: null,
        pinnedAt: null,
      }
    );
  }

  batch.update(
    doc(db, 'messes', params.messId, 'chatMessages', params.message.id),
    params.nextPinned
      ? {
          pinned: true,
          pinnedBy: params.actorUid,
          pinnedAt: serverTimestamp(),
        }
      : {
          pinned: false,
          pinnedBy: null,
          pinnedAt: null,
        }
  );

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }

  void appendAuditLog(params.messId, {
    actorUid: params.actorUid,
    actorName: params.actorName,
    actorRole: 'manager',
    type: 'chat',
    text: params.nextPinned
      ? `চ্যাটে ${params.message.senderName}-এর একটি মেসেজ পিন করেছেন`
      : `চ্যাট থেকে একটি পিন সরিয়েছেন`,
    before: null,
    after: params.nextPinned ? 'পিন করা' : 'আনপিন',
  });
}

export async function saveMessChatSettings(params: {
  messId: string;
  actorUid: string;
  actorName: string;
  chatEnabled: boolean;
  chatManagerOnly: boolean;
  prevChatEnabled: boolean;
  prevChatManagerOnly: boolean;
}): Promise<void> {
  await updateMessChatSettings({
    messId: params.messId,
    chatEnabled: params.chatEnabled,
    chatManagerOnly: params.chatManagerOnly,
  });

  const beforeLabel = `${params.prevChatEnabled ? 'চালু' : 'বন্ধ'}${params.prevChatManagerOnly ? ' · শুধু ম্যানেজার' : ''}`;
  const afterLabel = `${params.chatEnabled ? 'চালু' : 'বন্ধ'}${params.chatManagerOnly ? ' · শুধু ম্যানেজার' : ''}`;
  void appendAuditLog(params.messId, {
    actorUid: params.actorUid,
    actorName: params.actorName,
    actorRole: 'manager',
    type: 'chat',
    text: 'মেস চ্যাট সেটিংস বদলেছেন',
    before: beforeLabel,
    after: afterLabel,
  });
}

/**
 * Best-effort share/announcement message to Mess Chat for polls or manager handovers.
 * Respects chatEnabled & chatManagerOnly settings cleanly and never fails the primary flow.
 */
export async function sendPollSystemMessageToChat(params: {
  messId: string;
  senderId: string;
  senderName: string;
  text: string;
}): Promise<boolean> {
  if (typeof navigator !== 'undefined' && !navigator.onLine) return false;
  const cleanText = params.text.trim().slice(0, CHAT_CONSTRAINTS.TEXT_MAX);
  if (!params.messId || !params.senderId || !cleanText) return false;
  try {
    const messSnap = await getDoc(doc(db, 'messes', params.messId));
    if (!messSnap.exists()) return false;
    const messData = messSnap.data();
    if (messData.deactivated === true || messData.chatEnabled === false) {
      return false;
    }
    const cleanSenderName =
      params.senderName.trim().slice(0, CHAT_CONSTRAINTS.SENDER_NAME_MAX) ||
      'ম্যানেজার';
    const ref = doc(collection(db, 'messes', params.messId, 'chatMessages'));
    await setDoc(ref, {
      messId: params.messId,
      senderId: params.senderId,
      senderName: cleanSenderName,
      text: cleanText,
      imageUrl: null,
      replyToId: null,
      replyPreview: null,
      mentions: [],
      pinned: false,
      pinnedBy: null,
      pinnedAt: null,
      editedAt: null,
      deleted: false,
      deletedBy: null,
      deletedAt: null,
      createdAt: serverTimestamp(),
    });
    return true;
  } catch {
    return false;
  }
}

