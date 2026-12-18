import React, { useEffect, useRef, useState } from 'react';
import {
  Check,
  Edit2,
  Flag,
  MapPin,
  Phone,
  Send,
  Trash2,
  X,
} from 'lucide-react';
import { usePreferences } from '../contexts/PreferencesContext';
import {
  canDeleteChatMessage,
  canEditChatMessage,
  formatChatMessageTime,
} from '../lib/chatEngine';
import {
  deleteToLetEnquiryMessage,
  editToLetEnquiryMessage,
  sendToLetEnquiryMessage,
  subscribeToLetEnquiryMessages,
} from '../lib/toLetService';
import type { ToLetEnquiry, ToLetEnquiryMessage } from '../lib/toLetEngine';

interface ToLetEnquiryChatModalProps {
  enquiry: ToLetEnquiry;
  viewerUid: string;
  viewerName: string;
  isManagerViewer: boolean;
  onClose: () => void;
  onReport?: (enquiry: ToLetEnquiry) => void;
}

export const ToLetEnquiryChatModal: React.FC<ToLetEnquiryChatModalProps> = ({
  enquiry,
  viewerUid,
  viewerName,
  isManagerViewer,
  onClose,
  onReport,
}) => {
  const { lang } = usePreferences();
  const bn = lang !== 'en';
  const [messages, setMessages] = useState<ToLetEnquiryMessage[]>([]);
  const [loading, setLoading] = useState(true);
  const [draft, setDraft] = useState('');
  const [sending, setSending] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editText, setEditText] = useState('');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const listEndRef = useRef<HTMLDivElement | null>(null);

  const isAccepted = enquiry.status === 'accepted';

  useEffect(() => {
    if (!isAccepted) {
      setMessages([]);
      setLoading(false);
      return;
    }
    setLoading(true);
    const unsub = subscribeToLetEnquiryMessages(enquiry.id, true, (items) => {
      setMessages(items);
      setLoading(false);
    });
    return () => unsub();
  }, [enquiry.id, isAccepted]);

  useEffect(() => {
    listEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages.length]);

  const handleSend = async (e: React.FormEvent) => {
    e.preventDefault();
    const clean = draft.trim();
    if (!clean || sending || !isAccepted) return;
    setSending(true);
    setErrorMsg(null);
    try {
      await sendToLetEnquiryMessage({
        enquiry,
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
        enquiryId: enquiry.id,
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
        enquiryId: enquiry.id,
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

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/50 sm:items-center sm:p-4"
      role="dialog"
      aria-modal="true"
    >
      <div className="flex h-[90vh] w-full max-w-lg flex-col overflow-hidden rounded-t-3xl bg-[#F7F8F5] shadow-2xl dark:bg-slate-950 sm:h-[640px] sm:rounded-3xl">
        {/* Header */}
        <div className="flex items-center justify-between gap-2 bg-[#0B5D3B] px-4 py-3 text-white">
          <div className="min-w-0">
            <h2 className="truncate text-base font-bold">
              {isManagerViewer ? enquiry.enquirerName : enquiry.messName}
            </h2>
            <p className="truncate text-xs text-emerald-100">
              {enquiry.postArea} · {enquiry.postType === 'room' ? (bn ? 'রুম' : 'Room') : (bn ? 'সিট' : 'Seat')}
            </p>
          </div>
          <div className="flex shrink-0 items-center gap-1">
            {onReport && (
              <button
                type="button"
                onClick={() => onReport(enquiry)}
                className="flex h-11 w-11 items-center justify-center rounded-xl text-emerald-100 transition hover:bg-white/15 hover:text-white"
                aria-label={bn ? 'রিপোর্ট করুন' : 'Report'}
                title={bn ? 'রিপোর্ট করুন' : 'Report'}
              >
                <Flag className="h-4 w-4" />
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              className="flex h-11 w-11 items-center justify-center rounded-xl text-white transition hover:bg-white/15"
              aria-label={bn ? 'বন্ধ করুন' : 'Close'}
            >
              <X className="h-5 w-5" />
            </button>
          </div>
        </div>

        {/* Revealed contact info (STRICTLY post-accept only) */}
        {isAccepted && (enquiry.revealedAddress || enquiry.revealedPhone) && (
          <div className="border-b border-emerald-200 bg-emerald-50 px-4 py-3 dark:border-emerald-900 dark:bg-emerald-950/50">
            <p className="mb-1.5 text-[11px] font-semibold uppercase tracking-wide text-emerald-800 dark:text-emerald-300">
              {bn ? 'অনুমোদিত যোগাযোগ তথ্য' : 'Shared Contact Details'}
            </p>
            <div className="flex flex-col gap-1.5 text-sm text-emerald-950 dark:text-emerald-100">
              {enquiry.revealedAddress && (
                <div className="flex items-start gap-2">
                  <MapPin className="mt-0.5 h-4 w-4 shrink-0 text-[#0B5D3B] dark:text-emerald-400" />
                  <span className="break-words">{enquiry.revealedAddress}</span>
                </div>
              )}
              {enquiry.revealedPhone && (
                <a
                  href={`tel:${enquiry.revealedPhone}`}
                  className="inline-flex min-h-[36px] w-fit items-center gap-2 rounded-lg bg-[#0B5D3B] px-3 py-1.5 text-xs font-semibold text-white transition hover:bg-[#063D27]"
                >
                  <Phone className="h-3.5 w-3.5" />
                  <span>{enquiry.revealedPhone}</span>
                </a>
              )}
            </div>
          </div>
        )}

        {/* Messages body */}
        <div className="flex-1 space-y-3 overflow-y-auto px-4 py-3">
          {/* Initial enquiry card */}
          <div className="rounded-2xl border border-gray-200 bg-white p-3 shadow-sm dark:border-slate-800 dark:bg-slate-900">
            <p className="mb-1 text-[11px] font-semibold text-gray-500 dark:text-slate-400">
              {bn ? 'প্রাথমিক জিজ্ঞাসা' : 'Initial enquiry'} · {enquiry.enquirerName}
            </p>
            <p className="whitespace-pre-wrap break-words text-sm text-gray-800 dark:text-slate-100">
              {enquiry.message}
            </p>
            {isManagerViewer && enquiry.enquirerPhone && (
              <a
                href={`tel:${enquiry.enquirerPhone}`}
                className="mt-2 inline-flex items-center gap-1.5 text-xs font-semibold text-[#0B5D3B] hover:underline dark:text-emerald-400"
              >
                <Phone className="h-3.5 w-3.5" />
                {enquiry.enquirerPhone}
              </a>
            )}
          </div>

          {!isAccepted ? (
            <div className="rounded-2xl border border-amber-200 bg-amber-50 p-4 text-center text-sm text-amber-900 dark:border-amber-900 dark:bg-amber-950/50 dark:text-amber-200">
              {bn
                ? 'ম্যানেজার জিজ্ঞাসা গ্রহণ করার পরেই ১:১ চ্যাট চালু হবে।'
                : '1:1 chat unlocks only after the manager accepts this enquiry.'}
            </div>
          ) : loading ? (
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
                            onClick={() => handleSaveEdit(msg.id)}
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
                      <span>{formatChatMessageTime(msg.createdAtMs, lang)}</span>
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
                              onClick={() => handleDelete(msg.id)}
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
          )}
          <div ref={listEndRef} />
        </div>

        {errorMsg && (
          <div className="border-t border-red-200 bg-red-50 px-4 py-2 text-xs text-red-700 dark:border-red-900 dark:bg-red-950/60 dark:text-red-300">
            {errorMsg}
          </div>
        )}

        {/* Notice: enquiry never adds anyone to mess */}
        <p className="border-t border-gray-200 bg-white px-4 pt-2 text-[11px] text-gray-500 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-400">
          {bn
            ? 'নিরাপত্তা নোট: এই চ্যাটের মাধ্যমে কাউকে স্বয়ংক্রিয়ভাবে মেসে যোগ করা হয় না।'
            : 'Note: Chatting here never automatically adds anyone to a mess.'}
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
              placeholder={bn ? 'মেসেজ লিখুন...' : 'Type a message...'}
              className="max-h-28 min-h-[44px] flex-1 resize-none rounded-xl border border-gray-300 bg-[#F7F8F5] px-3 py-2.5 text-sm text-gray-900 focus:border-[#0B5D3B] focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-white"
            />
            <button
              type="submit"
              disabled={!draft.trim() || sending}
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
