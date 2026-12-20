import React, { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  AlertCircle,
  ArrowUpCircle,
  CalendarClock,
  Eye,
  Loader2,
  Megaphone,
  RefreshCw,
  Send,
  Users,
  XCircle,
} from 'lucide-react';
import { usePreferences } from '../../contexts/PreferencesContext';
import { useToast } from '../../contexts/ToastContext';
import {
  filterMessesForBroadcastSegment,
  type BroadcastSegment,
} from '../../lib/adminIntelligenceEngine';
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
  const { lang } = usePreferences();
  const bn = lang !== 'en';
  const { showToast } = useToast();
  const todayYMD = getTodayDhakaYMD();

  const [messes, setMesses] = useState<AdminMessSummary[]>([]);
  const [broadcasts, setBroadcasts] = useState<PlatformBroadcastDoc[]>([]);
  const [seenCounts, setSeenCounts] = useState<Record<string, number>>({});
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Segmented form state
  const [segment, setSegment] = useState<BroadcastSegment>('all');
  const [segmentArea, setSegmentArea] = useState('');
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
      setError(
        bn
          ? 'ঘোষণার তথ্য লোড করা যায়নি।'
          : 'Failed to load broadcasts.'
      );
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

  const areaOptions = useMemo(() => {
    const set = new Set<string>();
    for (const m of activeMesses) {
      const a = m.area.trim();
      if (a) set.add(a);
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [activeMesses]);

  const filteredMessOptions = useMemo(() => {
    const q = messQuery.trim().toLowerCase();
    if (!q) return activeMesses;
    return activeMesses.filter(
      (m) =>
        m.name.toLowerCase().includes(q) || m.area.toLowerCase().includes(q)
    );
  }, [activeMesses, messQuery]);

  const previewTargets = useMemo(
    () =>
      filterMessesForBroadcastSegment(activeMesses, segment, {
        area: segmentArea,
        singleMessId: selectedMessId,
      }),
    [activeMesses, segment, segmentArea, selectedMessId]
  );

  const previewSamples = previewTargets.slice(0, 5);
  const remainingPreviewCount = Math.max(
    0,
    previewTargets.length - previewSamples.length
  );

  const handleSend = async (e: React.FormEvent) => {
    e.preventDefault();
    if (sending) return;
    setFormError(null);

    const cleanTitle = title.trim();
    const cleanBody = body.trim();
    if (!cleanTitle || !cleanBody) {
      setFormError(
        bn
          ? 'ঘোষণার শিরোনাম ও বিবরণ উভয়ই লিখুন।'
          : 'Please enter both title and message.'
      );
      return;
    }

    const chosenMess =
      segment === 'single'
        ? activeMesses.find((m) => m.id === selectedMessId) ?? null
        : null;
    if (segment === 'single' && !chosenMess) {
      setFormError(
        bn ? 'একটি সক্রিয় মেস নির্বাচন করুন।' : 'Please select an active mess.'
      );
      return;
    }
    if (segment === 'area' && !segmentArea.trim()) {
      setFormError(
        bn ? 'একটি এলাকা নির্বাচন করুন।' : 'Please select or enter an area.'
      );
      return;
    }
    if (previewTargets.length === 0) {
      setFormError(
        bn
          ? 'এই সেগমেন্টে কোনো সক্রিয় মেস পাওয়া যায়নি।'
          : 'No active messes match this segment.'
      );
      return;
    }

    setSending(true);
    try {
      const res = await sendPlatformBroadcast({
        title: cleanTitle,
        body: cleanBody,
        expiresAt: expiresAt || null,
        targetMode: segment === 'all' ? 'all' : 'single',
        segment,
        segmentArea: segment === 'area' ? segmentArea.trim() : undefined,
        targetMess: chosenMess,
        allMesses: activeMesses,
        actorUid,
        actorEmail,
      });
      showToast(
        bn
          ? `${res.deliveredCount}টি মেসে ঘোষণা পাঠানো হয়েছে`
          : `Delivered to ${res.deliveredCount} mess(es)`
      );
      setTitle('');
      setBody('');
      setExpiresAt('');
      await loadAll();
    } catch (err) {
      setFormError(
        getSafeUiErrorMessage(
          err,
          bn ? 'ঘোষণা পাঠানো যায়নি।' : 'Could not send broadcast.'
        )
      );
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
      showToast(
        bn
          ? 'ঘোষণা বাতিল করা হয়েছে এবং সব মেস থেকে সরানো হয়েছে।'
          : 'Broadcast cancelled and removed from all mess boards.'
      );
      setCancellingItem(null);
      await loadAll();
    } catch (err) {
      showToast(
        getSafeUiErrorMessage(
          err,
          bn ? 'ঘোষণা বাতিল করা যায়নি।' : 'Could not cancel broadcast.'
        ),
        'error'
      );
    } finally {
      setCancelling(false);
    }
  };

  const segmentOptions: Array<{ id: BroadcastSegment; bn: string; en: string }> = [
    { id: 'all', bn: 'সব মেস', en: 'All' },
    { id: 'area', bn: 'এলাকা অনুযায়ী', en: 'By Area' },
    { id: 'managers_only', bn: 'শুধু ম্যানেজার', en: 'Managers' },
    { id: 'inactive', bn: 'নিষ্ক্রিয়/ধীর', en: 'Inactive 8d+' },
    { id: 'single', bn: 'নির্দিষ্ট মেস', en: 'Single Mess' },
  ];

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl sm:text-2xl font-bold text-[#14201A] dark:text-[#ECF3EE]">
            {bn ? 'ঘোষণা (Broadcast)' : 'Broadcasts'}
          </h1>
          <p className="text-xs sm:text-sm text-[#5B6B62] dark:text-[#98ABA0] mt-0.5">
            {bn
              ? 'সেগমেন্ট অনুযায়ী ঘোষণা পাঠান — বাস্তব ডেলিভারি ও দেখার সংখ্যা সহ'
              : 'Send segmented announcements with honest delivery & seen counts'}
          </p>
        </div>

        <button
          type="button"
          onClick={() => void loadAll()}
          className="min-h-[40px] px-3.5 rounded-xl bg-white dark:bg-[#13201A] hover:bg-[#EAF4EE] dark:hover:bg-[#1B2C24] border border-[#E3E9E4] dark:border-[#24372E] text-sm font-semibold text-[#14201A] dark:text-[#ECF3EE] inline-flex items-center gap-1.5 cursor-pointer"
        >
          <RefreshCw className="w-4 h-4 text-[#0B5D3B]" />
          <span>{bn ? 'রিফ্রেশ' : 'Refresh'}</span>
        </button>
      </div>

      {/* App Update Notice Shortcut */}
      <div className="rounded-2xl bg-[#EAF4EE] dark:bg-[#1B2C24] border border-[#0B5D3B]/20 px-4 py-3 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5 text-xs sm:text-sm text-[#063D27] dark:text-[#A7F3D0]">
          <ArrowUpCircle className="w-4 h-4 shrink-0 text-[#0B5D3B]" />
          <span>
            {bn
              ? 'অ্যাপ ভার্সন আপডেট ব্যানার চালাতে চান? অ্যাপ আপডেট সেটিংস ব্যবহার করুন।'
              : 'Need a version-gated app update banner? Use App Update settings.'}
          </span>
        </div>
        <Link
          to="/admin/app-update"
          className="text-xs font-bold text-[#0B5D3B] dark:text-[#6EE7B7] hover:underline shrink-0"
        >
          {bn ? 'অ্যাপ আপডেট খুলুন →' : 'Open App Update →'}
        </Link>
      </div>

      {/* Two-column layout: Compose + Sent List */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        {/* Composer */}
        <section className="lg:col-span-5 rounded-2xl bg-white dark:bg-[#13201A] border border-[#E3E9E4] dark:border-[#24372E] shadow-soft p-5 space-y-4">
          <div className="flex items-center gap-2">
            <span className="w-8 h-8 rounded-xl bg-[#FFF7ED] text-[#F97316] flex items-center justify-center">
              <Megaphone className="w-4 h-4" />
            </span>
            <h2 className="text-base font-bold text-[#14201A] dark:text-[#ECF3EE]">
              {bn ? 'নতুন ঘোষণা পাঠান' : 'Compose Broadcast'}
            </h2>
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

            {/* Segment Selector */}
            <div className="space-y-1.5">
              <div className="text-sm font-semibold text-[#14201A] dark:text-[#ECF3EE]">
                {bn ? 'কাদের কাছে যাবে (সেগমেন্ট)' : 'Target Segment'}
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                {segmentOptions.map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => setSegment(opt.id)}
                    className={`min-h-[40px] px-2.5 rounded-xl text-xs font-bold border transition-colors cursor-pointer ${
                      segment === opt.id
                        ? 'bg-[#EAF4EE] border-[#0B5D3B] text-[#0B5D3B]'
                        : 'bg-white dark:bg-[#0D1612] border-[#E3E9E4] dark:border-[#24372E] text-[#5B6B62]'
                    }`}
                  >
                    {bn ? opt.bn : opt.en}
                  </button>
                ))}
              </div>
            </div>

            {segment === 'area' && (
              <div className="space-y-2">
                <label
                  htmlFor="broadcast-area-select"
                  className="block text-xs font-semibold text-[#5B6B62] dark:text-[#98ABA0]"
                >
                  {bn ? 'এলাকা নির্বাচন করুন' : 'Select area'}
                </label>
                <select
                  id="broadcast-area-select"
                  value={segmentArea}
                  onChange={(e) => setSegmentArea(e.target.value)}
                  className="w-full min-h-[44px] px-3 rounded-xl bg-white dark:bg-[#0D1612] border border-[#E3E9E4] dark:border-[#24372E] text-sm text-[#14201A] dark:text-[#ECF3EE] focus:outline-none focus:border-[#0B5D3B]"
                >
                  <option value="">
                    {bn ? '-- এলাকা নির্বাচন করুন --' : '-- Select area --'}
                  </option>
                  {areaOptions.map((area) => (
                    <option key={area} value={area}>
                      {area}
                    </option>
                  ))}
                </select>
              </div>
            )}

            {segment === 'single' && (
              <div className="space-y-2">
                <input
                  type="search"
                  value={messQuery}
                  onChange={(e) => setMessQuery(e.target.value)}
                  placeholder={bn ? 'মেস খুঁজুন...' : 'Search mess...'}
                  className="w-full min-h-[40px] px-3 rounded-xl bg-[#F7F8F5] dark:bg-[#0D1612] border border-[#E3E9E4] dark:border-[#24372E] text-sm focus:outline-none focus:border-[#0B5D3B]"
                />
                <select
                  aria-label={bn ? 'মেস নির্বাচন' : 'Select mess'}
                  value={selectedMessId}
                  onChange={(e) => setSelectedMessId(e.target.value)}
                  className="w-full min-h-[44px] px-3 rounded-xl bg-white dark:bg-[#0D1612] border border-[#E3E9E4] dark:border-[#24372E] text-sm focus:outline-none focus:border-[#0B5D3B]"
                >
                  <option value="">
                    {bn ? '-- মেস নির্বাচন করুন --' : '-- Select mess --'}
                  </option>
                  {filteredMessOptions.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.name} {m.area ? `(${m.area})` : ''}
                    </option>
                  ))}
                </select>
              </div>
            )}

            {/* Live Segment Preview */}
            <div className="rounded-xl bg-[#F7F8F5] dark:bg-[#0D1612] border border-[#E3E9E4] dark:border-[#24372E] p-3 space-y-1.5">
              <div className="flex items-center justify-between text-xs font-bold text-[#14201A] dark:text-[#ECF3EE]">
                <span className="inline-flex items-center gap-1.5">
                  <Users className="w-3.5 h-3.5 text-[#0B5D3B]" />
                  <span>{bn ? 'টার্গেট প্রিভিউ' : 'Segment Preview'}</span>
                </span>
                <span className="text-[#0B5D3B] dark:text-[#6EE7B7] tabular-nums">
                  {bn
                    ? `${previewTargets.length}টি মেস`
                    : `${previewTargets.length} mess(es)`}
                </span>
              </div>
              {previewTargets.length === 0 ? (
                <p className="text-[11px] text-[#5B6B62] dark:text-[#98ABA0]">
                  {bn
                    ? 'এই ফিল্টারে কোনো সক্রিয় মেস নেই।'
                    : 'No active messes match this filter.'}
                </p>
              ) : (
                <p className="text-[11px] text-[#5B6B62] dark:text-[#98ABA0] leading-relaxed">
                  {previewSamples.map((m) => m.name).join(', ')}
                  {remainingPreviewCount > 0 &&
                    (bn
                      ? ` ও আরও ${remainingPreviewCount}টি`
                      : ` + ${remainingPreviewCount} more`)}
                  {segment === 'managers_only' && (
                    <span className="block mt-1 text-[#C2410C] font-semibold">
                      {bn
                        ? 'শিরোনামে “[ম্যানেজার]” ট্যাগ যুক্ত হবে।'
                        : 'Title will be prefixed with “[ম্যানেজার]”.'}
                    </span>
                  )}
                </p>
              )}
            </div>

            <div>
              <label
                htmlFor="broadcast-title"
                className="block text-sm font-semibold text-[#14201A] dark:text-[#ECF3EE] mb-1.5"
              >
                {bn ? 'শিরোনাম' : 'Title'}
              </label>
              <input
                id="broadcast-title"
                type="text"
                maxLength={150}
                required
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                disabled={sending}
                placeholder={
                  bn
                    ? 'যেমন: জরুরি সার্ভার রক্ষণাবেক্ষণ'
                    : 'e.g., Scheduled maintenance notice'
                }
                className="w-full min-h-[44px] px-3.5 rounded-xl bg-white dark:bg-[#0D1612] border border-[#E3E9E4] dark:border-[#24372E] text-sm focus:outline-none focus:border-[#0B5D3B]"
              />
            </div>

            <div>
              <label
                htmlFor="broadcast-body"
                className="block text-sm font-semibold text-[#14201A] dark:text-[#ECF3EE] mb-1.5"
              >
                {bn ? 'বিবরণ' : 'Message'}
              </label>
              <textarea
                id="broadcast-body"
                rows={4}
                maxLength={2000}
                required
                value={body}
                onChange={(e) => setBody(e.target.value)}
                disabled={sending}
                placeholder={
                  bn ? 'বিস্তারিত বার্তা লিখুন...' : 'Write your announcement...'
                }
                className="w-full px-3.5 py-2.5 rounded-xl bg-white dark:bg-[#0D1612] border border-[#E3E9E4] dark:border-[#24372E] text-sm focus:outline-none focus:border-[#0B5D3B] resize-y"
              />
            </div>

            <div>
              <div className="flex items-center justify-between mb-1.5">
                <label
                  htmlFor="broadcast-expiry"
                  className="text-sm font-semibold text-[#14201A] dark:text-[#ECF3EE]"
                >
                  {bn
                    ? 'মেয়াদ শেষের তারিখ (ঐচ্ছিক)'
                    : 'Expiry date (optional)'}
                </label>
                {expiresAt && (
                  <button
                    type="button"
                    onClick={() => setExpiresAt('')}
                    className="text-xs font-semibold text-[#DC2626] hover:underline cursor-pointer"
                  >
                    {bn ? 'মুছুন' : 'Clear'}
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
                className="w-full min-h-[44px] px-3.5 rounded-xl bg-white dark:bg-[#0D1612] border border-[#E3E9E4] dark:border-[#24372E] text-sm tabular-nums focus:outline-none focus:border-[#0B5D3B]"
              />
            </div>

            <button
              type="submit"
              disabled={sending || previewTargets.length === 0}
              className="w-full min-h-[48px] px-5 rounded-xl bg-[#0B5D3B] hover:bg-[#063D27] text-white font-bold text-sm sm:text-base inline-flex items-center justify-center gap-2 transition-colors disabled:opacity-60 cursor-pointer"
            >
              {sending ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <Send className="w-4 h-4" />
              )}
              <span>
                {sending
                  ? bn
                    ? 'পাঠানো হচ্ছে...'
                    : 'Sending...'
                  : bn
                    ? 'ঘোষণা পাঠান'
                    : 'Send Broadcast'}
              </span>
            </button>
          </form>
        </section>

        {/* Sent Broadcasts History */}
        <section className="lg:col-span-7 space-y-3">
          <h2 className="text-base font-bold text-[#14201A] dark:text-[#ECF3EE]">
            {bn
              ? `পাঠানো ঘোষণাসমূহ (${broadcasts.length})`
              : `Sent Broadcasts (${broadcasts.length})`}
          </h2>

          {loading ? (
            <div className="rounded-2xl bg-white dark:bg-[#13201A] border border-[#E3E9E4] dark:border-[#24372E] p-8 flex items-center justify-center gap-2 text-sm text-[#5B6B62]">
              <Loader2 className="w-5 h-5 animate-spin text-[#0B5D3B]" />
              <span>{bn ? 'লোড হচ্ছে...' : 'Loading...'}</span>
            </div>
          ) : error ? (
            <div className="rounded-2xl bg-[#FEF2F2] border border-[#DC2626]/25 p-4 text-sm text-[#DC2626]">
              {error}
            </div>
          ) : broadcasts.length === 0 ? (
            <div className="rounded-2xl bg-white dark:bg-[#13201A] border border-[#E3E9E4] dark:border-[#24372E] p-8 text-center text-sm text-[#5B6B62]">
              {bn
                ? 'এখনো কোনো প্ল্যাটফর্ম ঘোষণা পাঠানো হয়নি।'
                : 'No broadcasts sent yet.'}
            </div>
          ) : (
            <div className="space-y-3">
              {broadcasts.map((b) => {
                const isExpired = Boolean(b.expiresAt && todayYMD > b.expiresAt);
                const deliveredCount = b.targetMessIds.length;
                const seen = seenCounts[b.id];
                return (
                  <article
                    key={b.id}
                    className={`rounded-2xl bg-white dark:bg-[#13201A] border shadow-soft p-4 space-y-2.5 ${
                      !b.active
                        ? 'border-[#E3E9E4] dark:border-[#24372E] opacity-70'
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
                              ? bn
                                ? 'বাতিল করা হয়েছে'
                                : 'Cancelled'
                              : isExpired
                                ? bn
                                  ? 'মেয়াদ শেষ'
                                  : 'Expired'
                                : bn
                                  ? 'সক্রিয়'
                                  : 'Active'}
                          </span>
                          <span className="rounded-full bg-[#FFF7ED] text-[#C2410C] px-2.5 py-0.5 text-[11px] font-semibold">
                            {b.targetMode === 'all'
                              ? bn
                                ? `সকল মেস (${deliveredCount}টি)`
                                : `All messes (${deliveredCount})`
                              : `${b.targetMessName || (bn ? 'নির্দিষ্ট মেস' : 'Targeted')} (${deliveredCount})`}
                          </span>
                        </div>
                        <h3 className="text-sm sm:text-base font-bold text-[#14201A] dark:text-[#ECF3EE] break-words">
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
                          <span>{bn ? 'বাতিল করুন' : 'Cancel'}</span>
                        </button>
                      )}
                    </div>

                    <p className="text-xs sm:text-sm text-[#5B6B62] dark:text-[#98ABA0] whitespace-pre-line break-words">
                      {b.body}
                    </p>

                    <div className="pt-2 border-t border-[#E3E9E4] dark:border-[#24372E] flex flex-wrap items-center justify-between gap-2 text-xs text-[#5B6B62] dark:text-[#98ABA0] tabular-nums">
                      <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                        <span>{formatMsDateTime(b.createdAtMs)}</span>
                        {b.expiresAt && (
                          <span className="inline-flex items-center gap-1">
                            · <CalendarClock className="w-3.5 h-3.5" />{' '}
                            {bn ? 'মেয়াদ:' : 'Exp:'}{' '}
                            {formatDisplayDate(b.expiresAt)}
                          </span>
                        )}
                      </div>

                      <div className="flex items-center gap-3 font-semibold">
                        <span>
                          {bn
                            ? `পাঠানো: ${deliveredCount} মেস`
                            : `Delivered: ${deliveredCount}`}
                        </span>
                        <span className="inline-flex items-center gap-1 text-[#0B5D3B] dark:text-[#6EE7B7]">
                          <Eye className="w-3.5 h-3.5" />
                          <span>
                            {seen === undefined
                              ? bn
                                ? 'তথ্য নেই'
                                : 'N/A'
                              : bn
                                ? `${seen} দেখেছেন`
                                : `${seen} seen`}
                          </span>
                        </span>
                      </div>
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
          <div className="w-full max-w-md rounded-2xl bg-white dark:bg-[#13201A] border border-[#E3E9E4] dark:border-[#24372E] shadow-xl p-6 space-y-4">
            <h3 className="text-lg font-bold text-[#14201A] dark:text-[#ECF3EE]">
              {bn ? 'এই ঘোষণাটি বাতিল করবেন?' : 'Cancel this broadcast?'}
            </h3>
            <p className="text-sm text-[#5B6B62] dark:text-[#98ABA0] break-words">
              {bn
                ? `“${cancellingItem.title}” — বাতিল করলে সব মেসের নোটিশ বোর্ড থেকে এটি সাথে সাথে সরে যাবে।`
                : `“${cancellingItem.title}” will be removed from all mess notice boards immediately.`}
            </p>
            <div className="flex gap-2.5 pt-1">
              <button
                type="button"
                disabled={cancelling}
                onClick={() => void handleConfirmCancel()}
                className="flex-1 min-h-[44px] px-4 rounded-xl bg-[#DC2626] hover:bg-[#B91C1C] text-white text-sm font-bold inline-flex items-center justify-center gap-2 cursor-pointer disabled:opacity-60"
              >
                {cancelling && <Loader2 className="w-4 h-4 animate-spin" />}
                <span>{bn ? 'বাতিল করুন' : 'Confirm Cancel'}</span>
              </button>
              <button
                type="button"
                disabled={cancelling}
                onClick={() => setCancellingItem(null)}
                className="flex-1 min-h-[44px] px-4 rounded-xl border border-[#E3E9E4] dark:border-[#24372E] text-sm font-semibold cursor-pointer"
              >
                {bn ? 'ফিরে যান' : 'Back'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
