import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  CalendarClock,
  Eye,
  Loader2,
  Megaphone,
  RefreshCw,
  Send,
  XCircle,
} from 'lucide-react';
import { useToast } from '../../contexts/ToastContext';
import {
  cancelPlatformBroadcast,
  fetchAllAdminUsersAndMesses,
  fetchBroadcastSeenCount,
  fetchPlatformBroadcasts,
  sendPlatformBroadcast,
  type AdminMessSummary,
  type PlatformBroadcastDoc,
} from '../../lib/adminService';
import { getSafeUiErrorMessage } from '../../lib/authErrors';
import { formatDisplayDate, getTodayDhakaYMD } from '../../lib/dateUtils';

interface AdminBroadcastsTabProps {
  actorUid: string;
  actorEmail: string;
}

function formatMsDateTime(ms: number | null): string {
  if (!ms) return '—';
  try {
    return new Intl.DateTimeFormat('en-GB', {
      timeZone: 'Asia/Dhaka',
      day: '2-digit',
      month: 'short',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    }).format(new Date(ms));
  } catch {
    return '—';
  }
}

export const AdminBroadcastsTab: React.FC<AdminBroadcastsTabProps> = ({
  actorUid,
  actorEmail,
}) => {
  const { showToast } = useToast();
  const todayYMD = getTodayDhakaYMD();

  const [messes, setMesses] = useState<AdminMessSummary[]>([]);
  const [broadcasts, setBroadcasts] = useState<PlatformBroadcastDoc[]>([]);
  const [seenCounts, setSeenCounts] = useState<Record<string, number>>({});
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Form state
  const [targetMode, setTargetMode] = useState<'all' | 'single'>('all');
  const [selectedMessId, setSelectedMessId] = useState('');
  const [messQuery, setMessQuery] = useState('');
  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  const [expiresAt, setExpiresAt] = useState('');
  const [formError, setFormError] = useState<string | null>(null);
  const [sending, setSending] = useState(false);

  // Cancel modal state
  const [cancellingItem, setCancellingItem] =
    useState<PlatformBroadcastDoc | null>(null);
  const [cancelling, setCancelling] = useState(false);

  const loadAll = async () => {
    setLoading(true);
    setError(null);
    try {
      const [{ messes: allMesses }, list] = await Promise.all([
        fetchAllAdminUsersAndMesses(),
        fetchPlatformBroadcasts(),
      ]);
      setMesses(allMesses);
      setBroadcasts(list);

      // Load seen counts for up to 15 recent broadcasts in background
      const recent = list.slice(0, 15);
      const countEntries = await Promise.all(
        recent.map(async (b) => {
          const count = await fetchBroadcastSeenCount(b);
          return [b.id, count] as const;
        })
      );
      const map: Record<string, number> = {};
      for (const [id, c] of countEntries) map[id] = c;
      setSeenCounts(map);
    } catch (err) {
      console.error('Failed to load broadcasts:', err);
      setError('ঘোষণার তথ্য লোড করা যায়নি।');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadAll();
  }, []);

  const activeMesses = useMemo(
    () => messes.filter((m) => !m.deactivated),
    [messes]
  );

  const filteredMessOptions = useMemo(() => {
    const q = messQuery.trim().toLowerCase();
    if (!q) return activeMesses;
    return activeMesses.filter(
      (m) =>
        m.name.toLowerCase().includes(q) || m.area.toLowerCase().includes(q)
    );
  }, [activeMesses, messQuery]);

  const handleSend = async (e: React.FormEvent) => {
    e.preventDefault();
    if (sending) return;
    setFormError(null);

    const cleanTitle = title.trim();
    const cleanBody = body.trim();
    if (!cleanTitle || !cleanBody) {
      setFormError('ঘোষণার শিরোনাম ও বিবরণ উভয়ই লিখুন।');
      return;
    }

    const chosenMess =
      targetMode === 'single'
        ? activeMesses.find((m) => m.id === selectedMessId) ?? null
        : null;
    if (targetMode === 'single' && !chosenMess) {
      setFormError('একটি সক্রিয় মেস নির্বাচন করুন।');
      return;
    }

    setSending(true);
    try {
      await sendPlatformBroadcast({
        title: cleanTitle,
        body: cleanBody,
        expiresAt: expiresAt || null,
        targetMode,
        targetMess: chosenMess,
        allMesses: activeMesses,
        actorUid,
        actorEmail,
      });
      showToast('ঘোষণা পাঠানো হয়েছে ✓');
      setTitle('');
      setBody('');
      setExpiresAt('');
      await loadAll();
    } catch (err) {
      setFormError(getSafeUiErrorMessage(err, 'ঘোষণা পাঠানো যায়নি।'));
    } finally {
      setSending(false);
    }
  };

  const handleConfirmCancel = async () => {
    if (!cancellingItem || cancelling) return;
    setCancelling(true);
    try {
      await cancelPlatformBroadcast({
        broadcast: cancellingItem,
        allMessIds: messes.map((m) => m.id),
        actorEmail,
      });
      showToast('ঘোষণা বাতিল করা হয়েছে এবং সব মেস থেকে সরানো হয়েছে।');
      setCancellingItem(null);
      await loadAll();
    } catch (err) {
      showToast(
        getSafeUiErrorMessage(err, 'ঘোষণা বাতিল করা যায়নি।'),
        'error'
      );
    } finally {
      setCancelling(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl sm:text-2xl font-bold text-[#14201A]">ঘোষণা</h1>
          <p className="text-xs sm:text-sm text-[#5B6B62] mt-0.5">
            সকল মেস বা নির্দিষ্ট একটি মেসের নোটিশ বোর্ডে “Mess Manager টিম” নামে ঘোষণা পাঠান
          </p>
        </div>

        <button
          type="button"
          onClick={() => void loadAll()}
          className="min-h-[40px] px-3.5 rounded-xl bg-white hover:bg-[#EAF4EE] border border-[#E3E9E4] text-sm font-semibold text-[#14201A] inline-flex items-center gap-1.5 cursor-pointer"
        >
          <RefreshCw className="w-4 h-4 text-[#0B5D3B]" />
          <span>রিফ্রেশ</span>
        </button>
      </div>

      {/* Two-column layout on desktop: Compose + Sent List */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        {/* Composer */}
        <section className="lg:col-span-5 rounded-2xl bg-white border border-[#E3E9E4] shadow-soft p-5 space-y-4">
          <div className="flex items-center gap-2">
            <span className="w-8 h-8 rounded-xl bg-[#FFF7ED] text-[#F97316] flex items-center justify-center">
              <Megaphone className="w-4 h-4" />
            </span>
            <h2 className="text-base font-bold text-[#14201A]">নতুন ঘোষণা পাঠান</h2>
          </div>

          <form onSubmit={handleSend} noValidate className="space-y-4">
            {formError && (
              <div
                role="alert"
                className="rounded-xl bg-[#FEF2F2] border border-[#DC2626]/25 p-3 text-xs font-semibold text-[#DC2626] flex items-start gap-2"
              >
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                <span>{formError}</span>
              </div>
            )}

            {/* Target Mode */}
            <div className="space-y-1.5">
              <div className="text-sm font-semibold text-[#14201A]">
                কাদের কাছে যাবে
              </div>
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => setTargetMode('all')}
                  className={`min-h-[42px] px-3 rounded-xl text-xs sm:text-sm font-bold border transition-colors cursor-pointer ${
                    targetMode === 'all'
                      ? 'bg-[#EAF4EE] border-[#0B5D3B] text-[#0B5D3B]'
                      : 'bg-white border-[#E3E9E4] text-[#5B6B62]'
                  }`}
                >
                  সকল মেস ({activeMesses.length})
                </button>
                <button
                  type="button"
                  onClick={() => setTargetMode('single')}
                  className={`min-h-[42px] px-3 rounded-xl text-xs sm:text-sm font-bold border transition-colors cursor-pointer ${
                    targetMode === 'single'
                      ? 'bg-[#EAF4EE] border-[#0B5D3B] text-[#0B5D3B]'
                      : 'bg-white border-[#E3E9E4] text-[#5B6B62]'
                  }`}
                >
                  নির্দিষ্ট মেস
                </button>
              </div>
            </div>

            {targetMode === 'single' && (
              <div className="space-y-2">
                <input
                  type="search"
                  value={messQuery}
                  onChange={(e) => setMessQuery(e.target.value)}
                  placeholder="মেস খুঁজুন..."
                  className="w-full min-h-[40px] px-3 rounded-xl bg-[#F7F8F5] border border-[#E3E9E4] text-sm focus:outline-none focus:bg-white focus:border-[#0B5D3B]"
                />
                <select
                  aria-label="মেস নির্বাচন"
                  value={selectedMessId}
                  onChange={(e) => setSelectedMessId(e.target.value)}
                  className="w-full min-h-[44px] px-3 rounded-xl bg-white border border-[#E3E9E4] text-sm text-[#14201A] focus:outline-none focus:border-[#0B5D3B]"
                >
                  <option value="">-- মেস নির্বাচন করুন --</option>
                  {filteredMessOptions.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.name} {m.area ? `(${m.area})` : ''}
                    </option>
                  ))}
                </select>
              </div>
            )}

            <div>
              <label
                htmlFor="broadcast-title"
                className="block text-sm font-semibold text-[#14201A] mb-1.5"
              >
                শিরোনাম
              </label>
              <input
                id="broadcast-title"
                type="text"
                maxLength={150}
                required
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                disabled={sending}
                placeholder="যেমন: জরুরি সার্ভার রক্ষণাবেক্ষণ"
                className="w-full min-h-[44px] px-3.5 rounded-xl bg-white border border-[#E3E9E4] text-sm text-[#14201A] focus:outline-none focus:border-[#0B5D3B]"
              />
            </div>

            <div>
              <label
                htmlFor="broadcast-body"
                className="block text-sm font-semibold text-[#14201A] mb-1.5"
              >
                বিবরণ
              </label>
              <textarea
                id="broadcast-body"
                rows={4}
                maxLength={2000}
                required
                value={body}
                onChange={(e) => setBody(e.target.value)}
                disabled={sending}
                placeholder="বিস্তারিত বার্তা লিখুন..."
                className="w-full px-3.5 py-2.5 rounded-xl bg-white border border-[#E3E9E4] text-sm text-[#14201A] focus:outline-none focus:border-[#0B5D3B] resize-y"
              />
            </div>

            <div>
              <div className="flex items-center justify-between mb-1.5">
                <label
                  htmlFor="broadcast-expiry"
                  className="text-sm font-semibold text-[#14201A]"
                >
                  মেয়াদ শেষের তারিখ (ঐচ্ছিক)
                </label>
                {expiresAt && (
                  <button
                    type="button"
                    onClick={() => setExpiresAt('')}
                    className="text-xs font-semibold text-[#DC2626] hover:underline cursor-pointer"
                  >
                    মুছুন
                  </button>
                )}
              </div>
              <input
                id="broadcast-expiry"
                type="date"
                min={todayYMD}
                value={expiresAt}
                onChange={(e) => setExpiresAt(e.target.value)}
                disabled={sending}
                className="w-full min-h-[44px] px-3.5 rounded-xl bg-white border border-[#E3E9E4] text-sm tabular-nums focus:outline-none focus:border-[#0B5D3B]"
              />
            </div>

            <button
              type="submit"
              disabled={sending}
              className="w-full min-h-[48px] px-5 rounded-xl bg-[#0B5D3B] hover:bg-[#063D27] text-white font-bold text-sm sm:text-base inline-flex items-center justify-center gap-2 transition-colors disabled:opacity-60 cursor-pointer"
            >
              {sending ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <Send className="w-4 h-4" />
              )}
              <span>{sending ? 'পাঠানো হচ্ছে...' : 'ঘোষণা পাঠান'}</span>
            </button>
          </form>
        </section>

        {/* Sent Broadcasts History */}
        <section className="lg:col-span-7 space-y-3">
          <h2 className="text-base font-bold text-[#14201A]">
            পাঠানো ঘোষণাসমূহ ({broadcasts.length})
          </h2>

          {loading ? (
            <div className="rounded-2xl bg-white border border-[#E3E9E4] p-8 flex items-center justify-center gap-2 text-sm text-[#5B6B62]">
              <Loader2 className="w-5 h-5 animate-spin text-[#0B5D3B]" />
              <span>লোড হচ্ছে...</span>
            </div>
          ) : error ? (
            <div className="rounded-2xl bg-[#FEF2F2] border border-[#DC2626]/25 p-4 text-sm text-[#DC2626]">
              {error}
            </div>
          ) : broadcasts.length === 0 ? (
            <div className="rounded-2xl bg-white border border-[#E3E9E4] p-8 text-center text-sm text-[#5B6B62]">
              এখনো কোনো প্ল্যাটফর্ম ঘোষণা পাঠানো হয়নি।
            </div>
          ) : (
            <div className="space-y-3">
              {broadcasts.map((b) => {
                const isExpired = Boolean(b.expiresAt && todayYMD > b.expiresAt);
                return (
                  <article
                    key={b.id}
                    className={`rounded-2xl bg-white border shadow-soft p-4 space-y-2.5 ${
                      !b.active
                        ? 'border-[#E3E9E4] opacity-70'
                        : 'border-[#F97316]/40'
                    }`}
                  >
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div className="space-y-1 min-w-0">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span
                            className={`rounded-full px-2.5 py-0.5 text-[11px] font-bold ${
                              !b.active
                                ? 'bg-[#FEF2F2] text-[#DC2626]'
                                : isExpired
                                  ? 'bg-[#F1F5F2] text-[#5B6B62]'
                                  : 'bg-[#EAF4EE] text-[#0B5D3B]'
                            }`}
                          >
                            {!b.active
                              ? 'বাতিল করা হয়েছে'
                              : isExpired
                                ? 'মেয়াদ শেষ'
                                : 'সক্রিয়'}
                          </span>
                          <span className="rounded-full bg-[#FFF7ED] text-[#C2410C] px-2.5 py-0.5 text-[11px] font-semibold">
                            {b.targetMode === 'all'
                              ? `সকল মেস (${b.targetMessIds.length}টি)`
                              : b.targetMessName || 'নির্দিষ্ট মেস'}
                          </span>
                        </div>
                        <h3 className="text-sm sm:text-base font-bold text-[#14201A] break-words">
                          {b.title}
                        </h3>
                      </div>

                      {b.active && (
                        <button
                          type="button"
                          onClick={() => setCancellingItem(b)}
                          className="min-h-[36px] px-3 rounded-xl bg-[#FEF2F2] hover:bg-[#FEE2E2] text-[#DC2626] text-xs font-bold inline-flex items-center gap-1 shrink-0 cursor-pointer"
                        >
                          <XCircle className="w-3.5 h-3.5" />
                          <span>বাতিল করুন</span>
                        </button>
                      )}
                    </div>

                    <p className="text-xs sm:text-sm text-[#5B6B62] whitespace-pre-line break-words">
                      {b.body}
                    </p>

                    <div className="pt-2 border-t border-[#E3E9E4] flex flex-wrap items-center justify-between gap-2 text-xs text-[#5B6B62] tabular-nums">
                      <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                        <span>{formatMsDateTime(b.createdAtMs)}</span>
                        {b.expiresAt && (
                          <span className="inline-flex items-center gap-1">
                            · <CalendarClock className="w-3.5 h-3.5" /> মেয়াদ:{' '}
                            {formatDisplayDate(b.expiresAt)}
                          </span>
                        )}
                      </div>

                      <span className="inline-flex items-center gap-1 font-semibold text-[#0B5D3B]">
                        <Eye className="w-3.5 h-3.5" />
                        <span>{seenCounts[b.id] ?? 0} জন দেখেছেন</span>
                      </span>
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </section>
      </div>

      {/* Cancel Confirmation Modal */}
      {cancellingItem && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-[60] flex items-center justify-center bg-[#14201A]/55 p-4"
        >
          <div className="w-full max-w-md rounded-2xl bg-white border border-[#E3E9E4] shadow-xl p-6 space-y-4">
            <h3 className="text-lg font-bold text-[#14201A]">
              এই ঘোষণাটি বাতিল করবেন?
            </h3>
            <p className="text-sm text-[#5B6B62] break-words">
              “{cancellingItem.title}” — বাতিল করলে সব মেসের নোটিশ বোর্ড থেকে এটি সাথে সাথে সরে যাবে।
            </p>
            <div className="flex gap-2.5 pt-1">
              <button
                type="button"
                disabled={cancelling}
                onClick={() => void handleConfirmCancel()}
                className="flex-1 min-h-[44px] px-4 rounded-xl bg-[#DC2626] hover:bg-[#B91C1C] text-white text-sm font-bold inline-flex items-center justify-center gap-2 cursor-pointer disabled:opacity-60"
              >
                {cancelling && <Loader2 className="w-4 h-4 animate-spin" />}
                <span>বাতিল করুন</span>
              </button>
              <button
                type="button"
                disabled={cancelling}
                onClick={() => setCancellingItem(null)}
                className="flex-1 min-h-[44px] px-4 rounded-xl border border-[#E3E9E4] text-sm font-semibold text-[#14201A] cursor-pointer"
              >
                ফিরে যান
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
