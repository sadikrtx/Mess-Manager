import React, { useEffect, useRef, useState } from 'react';
import {
  Ban,
  Check,
  CheckCircle2,
  Edit2,
  Flag,
  Lock,
  MapPin,
  Phone,
  Send,
  Share2,
  ShieldCheck,
  Trash2,
  UserPlus,
  WifiOff,
  X,
  XCircle,
} from 'lucide-react';
import { usePreferences } from '../contexts/PreferencesContext';
import {
  canDeleteChatMessage,
  canEditChatMessage,
  formatChatMessageTime,
} from '../lib/chatEngine';
import { submitMessJoinRequest } from '../lib/joinProService';
import { lookupInviteByCode } from '../lib/messService';
import {
  acceptToLetEnquiry,
  blockUserFromEnquiry,
  declineToLetEnquiry,
  deleteToLetEnquiryMessage,
  editToLetEnquiryMessage,
  markEnquiryJoinRequested,
  markToLetEnquiryRead,
  offerJoinFromEnquiry,
  sendToLetEnquiryMessage,
  shareToLetEnquiryContact,
  subscribeToLetEnquiryMessages,
  withdrawToLetEnquiry,
} from '../lib/toLetService';
import {
  formatEnquiryStatusLabel,
  formatToLetTypeLabel,
  isEnquiryContactRevealed,
  type ToLetEnquiry,
  type ToLetEnquiryMessage,
} from '../lib/toLetEngine';

interface ToLetEnquiryChatModalProps {
  enquiry: ToLetEnquiry;
  viewerUid: string;
  viewerName: string;
  viewerPhotoURL?: string | null;
  isManagerViewer: boolean;
  managerInviteCode?: string | null;
  onClose: () => void;
  onReport?: (enquiry: ToLetEnquiry) => void;
  onUpdated?: (patch: Partial<ToLetEnquiry>) => void;
}

type InlineActionPanel = 'none' | 'share' | 'decline' | 'block' | 'withdraw';

export const ToLetEnquiryChatModal: React.FC<ToLetEnquiryChatModalProps> = ({
  enquiry,
  viewerUid,
  viewerName,
  viewerPhotoURL,
  isManagerViewer,
  managerInviteCode,
  onClose,
  onReport,
  onUpdated,
}) => {
  const { lang } = usePreferences();
  const bn = lang !== 'en';
  const [liveEnquiry, setLiveEnquiry] = useState<ToLetEnquiry>(enquiry);
  const [messages, setMessages] = useState<ToLetEnquiryMessage[]>([]);
  const [loading, setLoading] = useState(true);
  const [draft, setDraft] = useState('');
  const [sending, setSending] = useState(false);
  const [actionBusy, setActionBusy] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editText, setEditText] = useState('');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);
  const [panel, setPanel] = useState<InlineActionPanel>('none');
  const [reasonInput, setReasonInput] = useState('');
  const [manualAddress, setManualAddress] = useState('');
  const [manualPhone, setManualPhone] = useState('');
  const [isOnline, setIsOnline] = useState(
    typeof navigator !== 'undefined' ? navigator.onLine : true
  );
  const listEndRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    setLiveEnquiry(enquiry);
  }, [enquiry]);

  useEffect(() => {
    const onOnline = () => setIsOnline(true);
    const onOffline = () => setIsOnline(false);
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, []);

  const isAccepted = liveEnquiry.status === 'accepted';
  const isClosed =
    liveEnquiry.status === 'declined' || liveEnquiry.status === 'withdrawn';
  const contactRevealed = isEnquiryContactRevealed(liveEnquiry);

  // Mark read on open when unread badge exists
  useEffect(() => {
    const unread = isManagerViewer
      ? liveEnquiry.unreadByManager
      : liveEnquiry.unreadBySeeker;
    if (unread > 0) {
      void markToLetEnquiryRead({ enquiryId: liveEnquiry.id, isManagerViewer });
    }
  }, [liveEnquiry.id, isManagerViewer, liveEnquiry.unreadByManager, liveEnquiry.unreadBySeeker]);

  useEffect(() => {
    if (!isAccepted) {
      setMessages([]);
      setLoading(false);
      return;
    }
    setLoading(true);
    const unsub = subscribeToLetEnquiryMessages(liveEnquiry.id, true, (items) => {
      setMessages(items);
      setLoading(false);
      if (items.length > 0) {
        const last = items[items.length - 1];
        if (last.senderId !== viewerUid) {
          void markToLetEnquiryRead({ enquiryId: liveEnquiry.id, isManagerViewer });
        }
      }
    });
    return () => unsub();
  }, [liveEnquiry.id, isAccepted, isManagerViewer, viewerUid]);

  useEffect(() => {
    listEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages.length]);

  const applyPatch = (patch: Partial<ToLetEnquiry>) => {
    setLiveEnquiry((prev) => ({ ...prev, ...patch }));
    onUpdated?.(patch);
  };

  const handleSend = async (e: React.FormEvent) => {
    e.preventDefault();
    const clean = draft.trim();
    if (!clean || sending || !isAccepted) return;
    if (!isOnline) {
      setErrorMsg(
        bn
          ? 'আপনি এখন অফলাইনে আছেন। ইন্টারনেট সংযোগ ফিরলে আবার চেষ্টা করুন।'
          : 'You are offline. Reconnect and try again.'
      );
      return;
    }
    setSending(true);
    setErrorMsg(null);
    setSuccessMsg(null);
    try {
      await sendToLetEnquiryMessage({
        enquiry: liveEnquiry,
        senderUid: viewerUid,
        senderName: viewerName,
        text: clean,
        isManagerSender: isManagerViewer,
      });
      setDraft('');
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : bn
            ? 'মেসেজ পাঠানো যায়নি।'
            : 'Could not send message.'
      );
    } finally {
      setSending(false);
    }
  };

  const handleStartEdit = (msg: ToLetEnquiryMessage) => {
    setEditingId(msg.id);
    setEditText(msg.text);
    setErrorMsg(null);
  };

  const handleSaveEdit = async (msgId: string) => {
    const clean = editText.trim();
    if (!clean) return;
    setErrorMsg(null);
    try {
      await editToLetEnquiryMessage({
        enquiryId: liveEnquiry.id,
        messageId: msgId,
        text: clean,
      });
      setEditingId(null);
      setEditText('');
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : bn
            ? 'মেসেজ সম্পাদনা করা যায়নি (১৫ মিনিট সীমা)।'
            : 'Could not edit message (15-min window).'
      );
    }
  };

  const handleDelete = async (msgId: string) => {
    setErrorMsg(null);
    try {
      await deleteToLetEnquiryMessage({
        enquiryId: liveEnquiry.id,
        messageId: msgId,
        actorUid: viewerUid,
      });
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : bn
            ? 'মেসেজ মুছা যায়নি।'
            : 'Could not delete message.'
      );
    }
  };

  const handleAccept = async () => {
    setActionBusy(true);
    setErrorMsg(null);
    setSuccessMsg(null);
    try {
      await acceptToLetEnquiry({ enquiry: liveEnquiry, managerUid: viewerUid });
      applyPatch({ status: 'accepted', contactShared: false, revealedAddress: null, revealedPhone: null });
      setSuccessMsg(
        bn
          ? 'চ্যাট চালু হয়েছে। ঠিকানা/নম্বর এখনো গোপন রাখা হয়েছে।'
          : 'Chat unlocked. Address & phone remain private until you share them.'
      );
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : bn
            ? 'জিজ্ঞাসা গ্রহণ করা যায়নি।'
            : 'Could not accept enquiry.'
      );
    } finally {
      setActionBusy(false);
    }
  };

  const handleShareContact = async () => {
    setActionBusy(true);
    setErrorMsg(null);
    setSuccessMsg(null);
    try {
      const shared = await shareToLetEnquiryContact({
        enquiry: liveEnquiry,
        managerUid: viewerUid,
        manualAddress: manualAddress.trim() || undefined,
        manualPhone: manualPhone.trim() || undefined,
      });
      applyPatch({
        contactShared: true,
        revealedAddress: shared.address,
        revealedPhone: shared.phone,
      });
      setPanel('none');
      setManualAddress('');
      setManualPhone('');
      setSuccessMsg(
        bn
          ? 'ঠিকানা ও ফোন নম্বর শেয়ার করা হয়েছে।'
          : 'Address and phone number shared.'
      );
    } catch (err) {
      const msg = err instanceof Error ? err.message : '';
      if (liveEnquiry.targetType !== 'looking' && msg.includes('সঠিক ঠিকানা')) {
        setPanel('share');
      }
      setErrorMsg(
        msg || (bn ? 'ঠিকানা/নম্বর শেয়ার করা যায়নি।' : 'Could not share contact.')
      );
    } finally {
      setActionBusy(false);
    }
  };

  const handleOfferJoin = async () => {
    setActionBusy(true);
    setErrorMsg(null);
    setSuccessMsg(null);
    try {
      const code = await offerJoinFromEnquiry({
        enquiry: liveEnquiry,
        managerUid: viewerUid,
        inviteCode: managerInviteCode,
      });
      applyPatch({ joinOfferStatus: 'offered', joinOfferInviteCode: code });
      setSuccessMsg(
        bn
          ? 'মেসে যোগদানের অনুমতি পাঠানো হয়েছে।'
          : 'Join permission sent to seeker.'
      );
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : bn
            ? 'জয়েন অনুমতি পাঠানো যায়নি।'
            : 'Could not send join offer.'
      );
    } finally {
      setActionBusy(false);
    }
  };

  const handleSeekerSendJoinRequest = async () => {
    const code = liveEnquiry.joinOfferInviteCode;
    if (!code) return;
    setActionBusy(true);
    setErrorMsg(null);
    setSuccessMsg(null);
    try {
      const preview = await lookupInviteByCode(code);
      if (!preview) {
        throw new Error(
          bn
            ? 'ইনভাইট কোডটি আর সক্রিয় নেই। ম্যানেজারের সাথে চ্যাটে যোগাযোগ করুন।'
            : 'This invite code is no longer active. Please message the manager.'
        );
      }
      await submitMessJoinRequest({
        invite: preview,
        uid: viewerUid,
        userName: viewerName,
        userPhotoURL: viewerPhotoURL ?? null,
        note: bn ? 'এনকোয়ারি চ্যাট থেকে যোগদানের অনুরোধ' : 'Join request from enquiry chat',
        sourcePostId: liveEnquiry.targetType === 'tolet' ? liveEnquiry.postId : null,
        lang,
      });
      await markEnquiryJoinRequested(liveEnquiry.id);
      applyPatch({ joinOfferStatus: 'requested' });
      setSuccessMsg(
        bn
          ? 'অনুরোধ পাঠানো হয়েছে, ম্যানেজারের অনুমোদনের অপেক্ষায়।'
          : 'Join request sent. Waiting for manager approval.'
      );
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : bn
            ? 'যোগদানের অনুরোধ পাঠানো যায়নি।'
            : 'Could not send join request.'
      );
    } finally {
      setActionBusy(false);
    }
  };

  const handleConfirmDecline = async () => {
    if (reasonInput.trim().length < 3) {
      setErrorMsg(
        bn ? 'কমপক্ষে ৩ অক্ষরে কারণ লিখুন।' : 'Enter a reason (at least 3 characters).'
      );
      return;
    }
    setActionBusy(true);
    setErrorMsg(null);
    try {
      await declineToLetEnquiry({
        enquiry: liveEnquiry,
        managerUid: viewerUid,
        reason: reasonInput.trim(),
      });
      applyPatch({
        status: 'declined',
        decisionReason: reasonInput.trim(),
        contactShared: false,
        revealedAddress: null,
        revealedPhone: null,
      });
      setPanel('none');
      setReasonInput('');
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : bn
            ? 'বন্ধ করা যায়নি।'
            : 'Could not close enquiry.'
      );
    } finally {
      setActionBusy(false);
    }
  };

  const handleConfirmBlock = async () => {
    if (reasonInput.trim().length < 3) {
      setErrorMsg(
        bn ? 'ব্লক করার কারণ কমপক্ষে ৩ অক্ষরে লিখুন।' : 'Enter a block reason (min 3 chars).'
      );
      return;
    }
    setActionBusy(true);
    setErrorMsg(null);
    try {
      await blockUserFromEnquiry({
        enquiry: liveEnquiry,
        managerUid: viewerUid,
        managerName: viewerName,
        reason: reasonInput.trim(),
      });
      applyPatch({
        status: 'declined',
        blockedByManager: true,
        decisionReason: reasonInput.trim(),
        contactShared: false,
        revealedAddress: null,
        revealedPhone: null,
      });
      setPanel('none');
      setReasonInput('');
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : bn
            ? 'ব্লক করা যায়নি।'
            : 'Could not block user.'
      );
    } finally {
      setActionBusy(false);
    }
  };

  const handleConfirmWithdraw = async () => {
    setActionBusy(true);
    setErrorMsg(null);
    try {
      await withdrawToLetEnquiry({ enquiry: liveEnquiry, seekerUid: viewerUid });
      applyPatch({
        status: 'withdrawn',
        contactShared: false,
        revealedAddress: null,
        revealedPhone: null,
      });
      setPanel('none');
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : bn
            ? 'প্রত্যাহার করা যায়নি।'
            : 'Could not withdraw enquiry.'
      );
    } finally {
      setActionBusy(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/55 sm:items-center sm:p-4"
      role="dialog"
      aria-modal="true"
    >
      <div className="flex h-[92vh] w-full max-w-lg flex-col overflow-hidden rounded-t-3xl bg-[#F7F8F5] shadow-2xl dark:bg-slate-950 sm:h-[680px] sm:rounded-3xl">
        {/* Header */}
        <div className="flex items-center justify-between gap-2 bg-[#0B5D3B] px-4 py-3 text-white">
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <h2 className="truncate text-base font-bold">
                {isManagerViewer ? liveEnquiry.enquirerName : liveEnquiry.messName}
              </h2>
              <span className="shrink-0 rounded-md bg-white/15 px-1.5 py-0.5 text-[10px] font-semibold">
                {formatEnquiryStatusLabel(liveEnquiry.status, lang)}
              </span>
            </div>
            <p className="truncate text-xs text-emerald-100">
              {liveEnquiry.postArea} · {formatToLetTypeLabel(liveEnquiry.postType, lang)}
              {liveEnquiry.postTitle ? ` · ${liveEnquiry.postTitle}` : ''}
            </p>
          </div>
          <div className="flex shrink-0 items-center gap-1">
            {onReport && (
              <button
                type="button"
                onClick={() => onReport(liveEnquiry)}
                className="flex h-10 w-10 items-center justify-center rounded-xl text-emerald-100 transition hover:bg-white/15 hover:text-white"
                aria-label={bn ? 'রিপোর্ট করুন' : 'Report'}
                title={bn ? 'রিপোর্ট করুন' : 'Report'}
              >
                <Flag className="h-4 w-4" />
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              className="flex h-10 w-10 items-center justify-center rounded-xl text-white transition hover:bg-white/15"
              aria-label={bn ? 'বন্ধ করুন' : 'Close'}
            >
              <X className="h-5 w-5" />
            </button>
          </div>
        </div>

        {/* Offline Banner */}
        {!isOnline && (
          <div className="flex items-center gap-2 border-b border-amber-200 bg-amber-50 px-4 py-2 text-xs font-medium text-amber-900 dark:border-amber-900 dark:bg-amber-950/60 dark:text-amber-200">
            <WifiOff className="h-4 w-4 shrink-0" />
            <span>
              {bn
                ? 'অফলাইন মোড — নতুন মেসেজ পাঠাতে ইন্টারনেট সংযোগ প্রয়োজন।'
                : 'Offline — reconnect to send or update messages.'}
            </span>
          </div>
        )}

        {/* Privacy Banner OR Explicitly Shared Contact */}
        {contactRevealed ? (
          <div className="border-b border-emerald-200 bg-emerald-50 px-4 py-2.5 dark:border-emerald-900 dark:bg-emerald-950/50">
            <p className="mb-1 flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wide text-emerald-800 dark:text-emerald-300">
              <ShieldCheck className="h-3.5 w-3.5" />
              {bn ? 'ম্যানেজার শেয়ার করা যোগাযোগ তথ্য' : 'Shared Contact Details'}
            </p>
            <div className="flex flex-col gap-1 text-sm text-emerald-950 dark:text-emerald-100">
              {liveEnquiry.revealedAddress && (
                <div className="flex items-start gap-2">
                  <MapPin className="mt-0.5 h-4 w-4 shrink-0 text-[#0B5D3B] dark:text-emerald-400" />
                  <span className="break-words">{liveEnquiry.revealedAddress}</span>
                </div>
              )}
              {liveEnquiry.revealedPhone && (
                <a
                  href={`tel:${liveEnquiry.revealedPhone}`}
                  className="inline-flex min-h-[34px] w-fit items-center gap-2 rounded-lg bg-[#0B5D3B] px-3 py-1 text-xs font-semibold text-white transition hover:bg-[#063D27]"
                >
                  <Phone className="h-3.5 w-3.5" />
                  <span className="tabular-nums">{liveEnquiry.revealedPhone}</span>
                </a>
              )}
            </div>
          </div>
        ) : (
          <div className="flex items-center gap-2 border-b border-gray-200 bg-white px-4 py-2 text-[11px] text-gray-600 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-400">
            <Lock className="h-3.5 w-3.5 shrink-0 text-[#0B5D3B] dark:text-emerald-400" />
            <span>
              {bn
                ? 'ম্যানেজার চ্যাটে "ঠিকানা/নম্বর শেয়ার করুন" না চাপা পর্যন্ত ব্যক্তিগত তথ্য গোপন থাকবে।'
                : 'Address & phone stay hidden until manager explicitly shares them in this thread.'}
            </span>
          </div>
        )}

        {/* Action Toolbar */}
        {isManagerViewer && !isClosed && (
          <div className="flex flex-wrap items-center gap-1.5 border-b border-gray-200 bg-white px-3 py-2 dark:border-slate-800 dark:bg-slate-900">
            {liveEnquiry.status === 'pending' && (
              <button
                type="button"
                disabled={actionBusy}
                onClick={() => void handleAccept()}
                className="inline-flex min-h-[34px] items-center gap-1.5 rounded-lg bg-[#0B5D3B] px-3 py-1.5 text-xs font-semibold text-white transition hover:bg-[#063D27] disabled:opacity-50"
              >
                <CheckCircle2 className="h-3.5 w-3.5" />
                {bn ? 'চ্যাট চালু করুন' : 'Accept chat'}
              </button>
            )}
            {isAccepted && !contactRevealed && (
              <button
                type="button"
                disabled={actionBusy}
                onClick={() =>
                  liveEnquiry.targetType === 'looking'
                    ? setPanel(panel === 'share' ? 'none' : 'share')
                    : void handleShareContact()
                }
                className="inline-flex min-h-[34px] items-center gap-1.5 rounded-lg bg-[#F97316] px-2.5 py-1.5 text-xs font-semibold text-white transition hover:bg-orange-600 disabled:opacity-50"
              >
                <Share2 className="h-3.5 w-3.5" />
                {bn ? 'ঠিকানা/নম্বর শেয়ার করুন' : 'Share address/phone'}
              </button>
            )}
            {isAccepted && liveEnquiry.joinOfferStatus === 'none' && (
              <button
                type="button"
                disabled={actionBusy}
                onClick={() => void handleOfferJoin()}
                className="inline-flex min-h-[34px] items-center gap-1.5 rounded-lg border border-[#0B5D3B] bg-emerald-50 px-2.5 py-1.5 text-xs font-semibold text-[#0B5D3B] transition hover:bg-emerald-100 disabled:opacity-50 dark:border-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300"
              >
                <UserPlus className="h-3.5 w-3.5" />
                {bn ? 'জয়েন করার অনুমতি দিন' : 'Allow join request'}
              </button>
            )}
            <button
              type="button"
              disabled={actionBusy}
              onClick={() => {
                setReasonInput('');
                setPanel(panel === 'decline' ? 'none' : 'decline');
              }}
              className="inline-flex min-h-[34px] items-center gap-1 rounded-lg border border-gray-300 px-2.5 py-1.5 text-xs font-medium text-gray-700 hover:bg-gray-100 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
            >
              <XCircle className="h-3.5 w-3.5" />
              {bn ? 'বন্ধ / প্রত্যাখ্যান' : 'Close / Reject'}
            </button>
            <button
              type="button"
              disabled={actionBusy}
              onClick={() => {
                setReasonInput('');
                setPanel(panel === 'block' ? 'none' : 'block');
              }}
              className="inline-flex min-h-[34px] items-center gap-1 rounded-lg border border-red-200 bg-red-50 px-2.5 py-1.5 text-xs font-medium text-red-700 hover:bg-red-100 dark:border-red-900 dark:bg-red-950/50 dark:text-red-300"
            >
              <Ban className="h-3.5 w-3.5" />
              {bn ? 'ব্লক করুন' : 'Block'}
            </button>
          </div>
        )}

        {/* Seeker inline controls */}
        {!isManagerViewer && !isClosed && (
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-gray-200 bg-white px-3 py-2 dark:border-slate-800 dark:bg-slate-900">
            <div className="flex flex-wrap items-center gap-1.5">
              {liveEnquiry.joinOfferStatus === 'offered' &&
                liveEnquiry.joinOfferInviteCode && (
                  <button
                    type="button"
                    disabled={actionBusy}
                    onClick={() => void handleSeekerSendJoinRequest()}
                    className="inline-flex min-h-[34px] items-center gap-1.5 rounded-lg bg-[#0B5D3B] px-3 py-1.5 text-xs font-semibold text-white transition hover:bg-[#063D27] disabled:opacity-50"
                  >
                    <UserPlus className="h-3.5 w-3.5" />
                    {bn
                      ? 'মেসে যোগদানের অনুরোধ পাঠান'
                      : 'Send mess join request'}
                  </button>
                )}
              {liveEnquiry.joinOfferStatus === 'requested' && (
                <span className="inline-flex items-center gap-1 rounded-lg bg-emerald-50 px-2.5 py-1 text-xs font-semibold text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300">
                  <CheckCircle2 className="h-3.5 w-3.5" />
                  {bn
                    ? 'যোগদানের অনুরোধ পাঠানো হয়েছে'
                    : 'Join request pending approval'}
                </span>
              )}
            </div>
            <button
              type="button"
              disabled={actionBusy}
              onClick={() => setPanel(panel === 'withdraw' ? 'none' : 'withdraw')}
              className="inline-flex min-h-[32px] items-center gap-1 rounded-lg border border-gray-300 px-2.5 py-1 text-[11px] font-medium text-gray-600 hover:bg-gray-100 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
            >
              {bn ? 'জিজ্ঞাসা প্রত্যাহার করুন' : 'Withdraw'}
            </button>
          </div>
        )}

        {/* Inline Action Confirmation Panels */}
        {panel === 'share' && (
          <div className="space-y-2 border-b border-orange-200 bg-orange-50 px-4 py-3 dark:border-orange-900 dark:bg-orange-950/40">
            <p className="text-xs font-semibold text-orange-900 dark:text-orange-200">
              {bn
                ? 'এই প্রার্থীর সাথে শেয়ার করার জন্য ঠিকানা ও ফোন নম্বর দিন:'
                : 'Enter address and phone number to share with this seeker:'}
            </p>
            <input
              type="text"
              value={manualAddress}
              onChange={(e) => setManualAddress(e.target.value)}
              placeholder={bn ? 'সঠিক ঠিকানা (যেমন: বাড়ি ১২, রোড ৪...)' : 'Exact address'}
              maxLength={300}
              className="w-full rounded-lg border border-orange-300 bg-white px-3 py-2 text-xs text-gray-900 focus:border-[#0B5D3B] focus:outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-white"
            />
            <input
              type="tel"
              value={manualPhone}
              onChange={(e) => setManualPhone(e.target.value)}
              placeholder={bn ? 'ফোন নম্বর (যেমন: 017XXXXXXXX)' : 'Phone number'}
              maxLength={30}
              className="w-full rounded-lg border border-orange-300 bg-white px-3 py-2 text-xs text-gray-900 focus:border-[#0B5D3B] focus:outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-white"
            />
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setPanel('none')}
                className="rounded-lg border border-gray-300 bg-white px-3 py-1.5 text-xs font-medium text-gray-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
              >
                {bn ? 'বাতিল' : 'Cancel'}
              </button>
              <button
                type="button"
                disabled={actionBusy}
                onClick={() => void handleShareContact()}
                className="rounded-lg bg-[#F97316] px-3 py-1.5 text-xs font-semibold text-white hover:bg-orange-600 disabled:opacity-50"
              >
                {bn ? 'শেয়ার নিশ্চিত করুন' : 'Confirm share'}
              </button>
            </div>
          </div>
        )}

        {(panel === 'decline' || panel === 'block') && (
          <div className="space-y-2 border-b border-red-200 bg-red-50 px-4 py-3 dark:border-red-900 dark:bg-red-950/40">
            <p className="text-xs font-semibold text-red-900 dark:text-red-200">
              {panel === 'block'
                ? bn
                  ? 'এই ব্যবহারকারীকে ব্লক করলে তিনি আর এই মেসে জিজ্ঞাসা বা যোগদানের অনুরোধ পাঠাতে পারবেন না।'
                  : 'Blocking stops this user from sending future enquiries or join requests to this mess.'
                : bn
                  ? 'জিজ্ঞাসা বন্ধ বা প্রত্যাখ্যানের কারণ লিখুন (বাধ্যতামূলক):'
                  : 'Enter a reason for closing/declining (required):'}
            </p>
            <textarea
              value={reasonInput}
              onChange={(e) => setReasonInput(e.target.value)}
              rows={2}
              maxLength={300}
              placeholder={bn ? 'যেমন: সিটটি ইতিমধ্যে পূর্ণ হয়ে গেছে...' : 'Reason...'}
              className="w-full rounded-lg border border-red-300 bg-white px-3 py-2 text-xs text-gray-900 focus:border-red-500 focus:outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-white"
            />
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setPanel('none')}
                className="rounded-lg border border-gray-300 bg-white px-3 py-1.5 text-xs font-medium text-gray-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
              >
                {bn ? 'বাতিল' : 'Cancel'}
              </button>
              <button
                type="button"
                disabled={actionBusy}
                onClick={() =>
                  void (panel === 'block' ? handleConfirmBlock() : handleConfirmDecline())
                }
                className="rounded-lg bg-red-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-red-700 disabled:opacity-50"
              >
                {panel === 'block'
                  ? bn
                    ? 'হ্যাঁ, ব্লক করুন'
                    : 'Confirm block'
                  : bn
                    ? 'হ্যাঁ, বন্ধ করুন'
                    : 'Confirm close'}
              </button>
            </div>
          </div>
        )}

        {panel === 'withdraw' && (
          <div className="space-y-2 border-b border-amber-200 bg-amber-50 px-4 py-3 dark:border-amber-900 dark:bg-amber-950/40">
            <p className="text-xs font-semibold text-amber-900 dark:text-amber-200">
              {bn
                ? 'আপনি কি নিশ্চিতভাবে এই জিজ্ঞাসা প্রত্যাহার করতে চান?'
                : 'Are you sure you want to withdraw this enquiry?'}
            </p>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setPanel('none')}
                className="rounded-lg border border-gray-300 bg-white px-3 py-1.5 text-xs font-medium text-gray-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
              >
                {bn ? 'না' : 'Cancel'}
              </button>
              <button
                type="button"
                disabled={actionBusy}
                onClick={() => void handleConfirmWithdraw()}
                className="rounded-lg bg-amber-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-amber-700 disabled:opacity-50"
              >
                {bn ? 'হ্যাঁ, প্রত্যাহার করুন' : 'Confirm withdraw'}
              </button>
            </div>
          </div>
        )}

        {/* Messages Body */}
        <div className="flex-1 space-y-3 overflow-y-auto px-4 py-3">
          {/* Initial enquiry card (NO phone displayed) */}
          <div className="rounded-2xl border border-gray-200 bg-white p-3 shadow-sm dark:border-slate-800 dark:bg-slate-900">
            <p className="mb-1 text-[11px] font-semibold text-gray-500 dark:text-slate-400">
              {liveEnquiry.targetType === 'looking'
                ? bn
                  ? 'ম্যানেজারের প্রথম বার্তা'
                  : 'Manager outreach'
                : bn
                  ? 'প্রাথমিক জিজ্ঞাসা'
                  : 'Initial enquiry'}{' '}
              · {liveEnquiry.targetType === 'looking' ? liveEnquiry.messName : liveEnquiry.enquirerName}
            </p>
            <p className="whitespace-pre-wrap break-words text-sm text-gray-800 dark:text-slate-100">
              {liveEnquiry.message}
            </p>
          </div>

          {liveEnquiry.status === 'pending' && (
            <div className="rounded-2xl border border-amber-200 bg-amber-50 p-4 text-center text-sm text-amber-900 dark:border-amber-900 dark:bg-amber-950/50 dark:text-amber-200">
              {isManagerViewer
                ? bn
                  ? 'কথা শুরু করতে উপরের "চ্যাট চালু করুন" বাটনে ট্যাপ করুন। ঠিকানা/নম্বর শেয়ার করার আগে গোপন থাকবে।'
                  : 'Tap "Accept chat" above to open 1:1 messaging. Address & phone stay hidden.'
                : bn
                  ? 'ম্যানেজার জিজ্ঞাসা গ্রহণ করার পরেই ১:১ চ্যাট চালু হবে।'
                  : '1:1 chat unlocks once the manager accepts this enquiry.'}
            </div>
          )}

          {liveEnquiry.status === 'declined' && (
            <div className="rounded-2xl border border-red-200 bg-red-50 p-4 text-center text-sm text-red-800 dark:border-red-900 dark:bg-red-950/50 dark:text-red-200">
              <p className="font-semibold">
                {liveEnquiry.blockedByManager
                  ? bn
                    ? 'এই থ্রেডটি ব্লক করে বন্ধ করা হয়েছে।'
                    : 'This enquiry was closed and blocked.'
                  : bn
                    ? 'ম্যানেজার এই জিজ্ঞাসাটি বন্ধ করেছেন।'
                    : 'This enquiry was closed by the manager.'}
              </p>
              {liveEnquiry.decisionReason && (
                <p className="mt-1 text-xs">
                  {bn ? 'কারণ:' : 'Reason:'} {liveEnquiry.decisionReason}
                </p>
              )}
            </div>
          )}

          {liveEnquiry.status === 'withdrawn' && (
            <div className="rounded-2xl border border-gray-200 bg-gray-100 p-4 text-center text-sm text-gray-700 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-300">
              {bn
                ? 'এই জিজ্ঞাসাটি প্রত্যাহার করা হয়েছে।'
                : 'This enquiry was withdrawn.'}
            </div>
          )}

          {isAccepted && (
            loading ? (
              <div className="space-y-2 py-4">
                <div className="h-12 w-2/3 animate-pulse rounded-2xl bg-gray-200 dark:bg-slate-800" />
                <div className="ml-auto h-12 w-2/3 animate-pulse rounded-2xl bg-emerald-100 dark:bg-slate-700" />
              </div>
            ) : messages.length === 0 ? (
              <p className="py-6 text-center text-xs text-gray-500 dark:text-slate-400">
                {bn
                  ? 'এখনো কোনো মেসেজ নেই। ভিজিট বা সিট সম্পর্কে কথা শুরু করুন।'
                  : 'No messages yet. Start a conversation about the seat or visit.'}
              </p>
            ) : (
              messages.map((msg) => {
                const mine = msg.senderId === viewerUid;
                const allowEdit = canEditChatMessage(msg, viewerUid);
                const allowDelete = canDeleteChatMessage(msg, viewerUid, isManagerViewer);
                const isEditing = editingId === msg.id;

                return (
                  <div
                    key={msg.id}
                    className={`flex flex-col ${mine ? 'items-end' : 'items-start'}`}
                  >
                    <div
                      className={`max-w-[85%] rounded-2xl px-3.5 py-2.5 shadow-sm ${
                        mine
                          ? 'bg-[#0B5D3B] text-white'
                          : 'border border-gray-200 bg-white text-gray-900 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-100'
                      }`}
                    >
                      {!mine && (
                        <p className="mb-0.5 text-[11px] font-semibold text-[#0B5D3B] dark:text-emerald-400">
                          {msg.senderName}
                        </p>
                      )}

                      {msg.deleted ? (
                        <p
                          className={`text-xs italic ${
                            mine ? 'text-emerald-100/80' : 'text-gray-400 dark:text-slate-500'
                          }`}
                        >
                          {bn ? 'এই মেসেজটি মুছে ফেলা হয়েছে' : 'This message was deleted'}
                        </p>
                      ) : isEditing ? (
                        <div className="space-y-2">
                          <textarea
                            value={editText}
                            onChange={(e) => setEditText(e.target.value)}
                            rows={2}
                            maxLength={2000}
                            className="w-full min-w-[200px] rounded-lg border border-gray-300 bg-white px-2.5 py-1.5 text-sm text-gray-900 focus:outline-none focus:ring-2 focus:ring-orange-400"
                          />
                          <div className="flex justify-end gap-1.5">
                            <button
                              type="button"
                              onClick={() => setEditingId(null)}
                              className="rounded-lg bg-black/15 px-2.5 py-1 text-xs font-medium text-white"
                            >
                              {bn ? 'বাতিল' : 'Cancel'}
                            </button>
                            <button
                              type="button"
                              onClick={() => void handleSaveEdit(msg.id)}
                              className="inline-flex items-center gap-1 rounded-lg bg-[#F97316] px-2.5 py-1 text-xs font-semibold text-white"
                            >
                              <Check className="h-3 w-3" />
                              {bn ? 'সংরক্ষণ' : 'Save'}
                            </button>
                          </div>
                        </div>
                      ) : (
                        <p className="whitespace-pre-wrap break-words text-sm leading-relaxed">
                          {msg.text}
                        </p>
                      )}

                      <div
                        className={`mt-1 flex items-center justify-end gap-2 text-[10px] ${
                          mine ? 'text-emerald-100/85' : 'text-gray-400 dark:text-slate-500'
                        }`}
                      >
                        <span className="tabular-nums">
                          {formatChatMessageTime(msg.createdAtMs, lang)}
                        </span>
                        {msg.editedAtMs > 0 && !msg.deleted && (
                          <span>{bn ? '(সম্পাদিত)' : '(edited)'}</span>
                        )}
                        {!isEditing && !msg.deleted && (allowEdit || allowDelete) && (
                          <span className="flex items-center gap-1">
                            {allowEdit && (
                              <button
                                type="button"
                                onClick={() => handleStartEdit(msg)}
                                className="rounded p-0.5 opacity-80 hover:opacity-100"
                                aria-label={bn ? 'সম্পাদনা' : 'Edit'}
                              >
                                <Edit2 className="h-3 w-3" />
                              </button>
                            )}
                            {allowDelete && (
                              <button
                                type="button"
                                onClick={() => void handleDelete(msg.id)}
                                className="rounded p-0.5 opacity-80 hover:opacity-100"
                                aria-label={bn ? 'মুছুন' : 'Delete'}
                              >
                                <Trash2 className="h-3 w-3" />
                              </button>
                            )}
                          </span>
                        )}
                      </div>
                    </div>
                  </div>
                );
              })
            )
          )}
          <div ref={listEndRef} />
        </div>

        {successMsg && (
          <div className="border-t border-emerald-200 bg-emerald-50 px-4 py-2 text-xs font-medium text-emerald-800 dark:border-emerald-900 dark:bg-emerald-950/60 dark:text-emerald-300">
            {successMsg}
          </div>
        )}

        {errorMsg && (
          <div className="border-t border-red-200 bg-red-50 px-4 py-2 text-xs text-red-700 dark:border-red-900 dark:bg-red-950/60 dark:text-red-300">
            {errorMsg}
          </div>
        )}

        {/* Privacy & safety note */}
        <p className="border-t border-gray-200 bg-white px-4 pt-2 text-[11px] text-gray-500 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-400">
          {bn
            ? 'নিরাপত্তা নোট: এই ব্যক্তিগত চ্যাট শুধু আপনি ও অপর পক্ষই পড়তে পারবেন (অ্যাডমিনও নয়)। কাউকে স্বয়ংক্রিয়ভাবে মেসে যোগ করা হয় না।'
            : 'Private 1:1 thread: readable only by you and the other party (not even admin). Never auto-adds to a mess.'}
        </p>

        {/* Composer */}
        {isAccepted && (
          <form
            onSubmit={handleSend}
            className="flex items-end gap-2 bg-white px-3 py-2.5 dark:bg-slate-900"
          >
            <textarea
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              rows={1}
              maxLength={2000}
              disabled={!isOnline}
              placeholder={bn ? 'মেসেজ লিখুন...' : 'Type a message...'}
              className="max-h-28 min-h-[44px] flex-1 resize-none rounded-xl border border-gray-300 bg-[#F7F8F5] px-3 py-2.5 text-sm text-gray-900 focus:border-[#0B5D3B] focus:outline-none disabled:opacity-60 dark:border-slate-700 dark:bg-slate-800 dark:text-white"
            />
            <button
              type="submit"
              disabled={!draft.trim() || sending || !isOnline}
              className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-[#0B5D3B] text-white transition hover:bg-[#063D27] disabled:opacity-50"
              aria-label={bn ? 'পাঠান' : 'Send'}
            >
              <Send className="h-4 w-4" />
            </button>
          </form>
        )}
      </div>
    </div>
  );
};
