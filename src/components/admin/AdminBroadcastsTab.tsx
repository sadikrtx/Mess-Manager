import React, { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  AlertCircle,
  ArrowUpCircle,
  Bell,
  Bookmark,
  CalendarClock,
  CheckCircle2,
  Clock,
  Copy,
  Eye,
  FileEdit,
  FlaskConical,
  Link2,
  Loader2,
  Megaphone,
  RefreshCw,
  Send,
  ShieldAlert,
  Trash2,
  Users,
  XCircle,
} from 'lucide-react';
import { AdminPageHeader } from './AdminPageHeader';
import { usePreferences } from '../../contexts/PreferencesContext';
import { useToast } from '../../contexts/ToastContext';
import { normalizeCanonicalArea } from '../../lib/areaDiscoveryEngine';
import type { BroadcastSegment } from '../../lib/adminIntelligenceEngine';
import {
  fetchAllAdminUsersAndMesses,
  type AdminMessSummary,
} from '../../lib/adminService';
import {
  BROADCAST_DEEP_LINK_PRESETS,
  BROADCAST_SEGMENT_OPTIONS,
  dhakaDateTimeToMs,
  formatBroadcastSegmentLabel,
  formatDhakaDateTime,
  getDefaultDhakaScheduleInputs,
  normalizeBroadcastDeepLink,
  resolveBroadcastRecipients,
  type BroadcastDeliveryStats,
  type BroadcastProDoc,
  type BroadcastProSegment,
  type BroadcastRecipientDirectory,
  type BroadcastTemplateItem,
} from '../../lib/broadcastProEngine';
import {
  cancelBroadcastPro,
  createBroadcastPro,
  deleteBroadcastTemplate,
  dispatchScheduledBroadcast,
  fetchBroadcastDeliveryStats,
  fetchBroadcastsPro,
  fetchBroadcastTemplates,
  fetchRecipientUserDirectory,
  saveBroadcastTemplate,
  sendBroadcastTestToAdmin,
} from '../../lib/broadcastProService';
import { getSafeUiErrorMessage } from '../../lib/authErrors';
import { formatDisplayDate, getTodayDhakaYMD } from '../../lib/dateUtils';

interface AdminBroadcastsTabProps {
  actorUid: string;
  actorEmail: string;
  initialPrefill?: {
    segment: BroadcastSegment | BroadcastProSegment;
    messId?: string;
    title?: string;
    body?: string;
  } | null;
  onClearInitialPrefill?: () => void;
}

type HistoryFilter = 'all' | 'sent' | 'scheduled' | 'cancelled' | 'expired';

function mapIncomingSegment(seg: BroadcastSegment | BroadcastProSegment): BroadcastProSegment {
  if (seg === 'inactive') return 'inactive_14d';
  return seg;
}

function isBroadcastExpired(b: BroadcastProDoc, todayYMD: string): boolean {
  return b.status === 'sent' && Boolean(b.expiresAt && b.expiresAt < todayYMD);
}

interface BroadcastLocalDraft {
  id: string;
  title: string;
  body: string;
  segment: BroadcastProSegment;
  segmentArea: string;
  selectedMessId: string;
  deepLinkPreset: string;
  customDeepLink: string;
  expiresAt: string;
  sendPush: boolean;
  savedAtMs: number;
}

const RATE_LIMIT_MAX_PER_HOUR = 5;
const RATE_LIMIT_COOLDOWN_MS = 60_000;
const HOUR_MS = 60 * 60 * 1000;

function draftStorageKey(email: string): string {
  return `mf_broadcast_drafts_v1:${email.trim().toLowerCase() || 'admin'}`;
}

function readLocalDrafts(email: string): BroadcastLocalDraft[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(draftStorageKey(email));
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((x): x is BroadcastLocalDraft => Boolean(x && typeof x.id === 'string')).slice(0, 15);
  } catch {
    return [];
  }
}

function writeLocalDrafts(email: string, items: BroadcastLocalDraft[]): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(draftStorageKey(email), JSON.stringify(items.slice(0, 15)));
  } catch {
    // ignore quota errors
  }
}

export const AdminBroadcastsTab: React.FC<AdminBroadcastsTabProps> = ({
  actorUid,
  actorEmail,
  initialPrefill,
  onClearInitialPrefill,
}) => {
  const { lang } = usePreferences();
  const bn = lang !== 'en';
  const { showToast } = useToast();
  const todayYMD = getTodayDhakaYMD();

  const [messes, setMesses] = useState<AdminMessSummary[]>([]);
  const [directory, setDirectory] = useState<BroadcastRecipientDirectory>({
    managerUidsByMess: {},
    memberUidsByMess: {},
    usersByUid: {},
    pushInfoLoaded: false,
  });
  const [directoryLoading, setDirectoryLoading] = useState(true);
  const [broadcasts, setBroadcasts] = useState<BroadcastProDoc[]>([]);
  const [statsMap, setStatsMap] = useState<Record<string, BroadcastDeliveryStats>>({});
  const [templates, setTemplates] = useState<BroadcastTemplateItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Composer state
  const [segment, setSegment] = useState<BroadcastProSegment>('all');
  const [segmentArea, setSegmentArea] = useState('');
  const [selectedMessId, setSelectedMessId] = useState('');
  const [messQuery, setMessQuery] = useState('');
  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  const [deepLinkPreset, setDeepLinkPreset] = useState('');
  const [customDeepLink, setCustomDeepLink] = useState('');
  const [expiresAt, setExpiresAt] = useState('');
  const [sendPush, setSendPush] = useState(false);

  // Schedule state (Asia/Dhaka)
  const defaultSched = useMemo(() => getDefaultDhakaScheduleInputs(90), []);
  const [sendMode, setSendMode] = useState<'now' | 'schedule'>('now');
  const [scheduleDate, setScheduleDate] = useState(defaultSched.dateYMD);
  const [scheduleTime, setScheduleTime] = useState(defaultSched.timeHHMM);

  // Template UI state
  const [selectedTemplateId, setSelectedTemplateId] = useState('');
  const [showSaveTemplate, setShowSaveTemplate] = useState(false);
  const [templateName, setTemplateName] = useState('');
  const [savingTemplate, setSavingTemplate] = useState(false);
  const [deletingTemplate, setDeletingTemplate] = useState(false);

  // Form submission state
  const [formError, setFormError] = useState<string | null>(null);
  const [sending, setSending] = useState(false);
  const [testingSend, setTestingSend] = useState(false);
  const [dispatchingId, setDispatchingId] = useState<string | null>(null);

  // History filter + cancel/confirm modals + drafts + rate-limit tick
  const [historyFilter, setHistoryFilter] = useState<HistoryFilter>('all');
  const [cancellingItem, setCancellingItem] = useState<BroadcastProDoc | null>(null);
  const [cancelling, setCancelling] = useState(false);
  const [drafts, setDrafts] = useState<BroadcastLocalDraft[]>(() => readLocalDrafts(actorEmail));
  const [confirmSendOpen, setConfirmSendOpen] = useState(false);
  const [confirmDispatchItem, setConfirmDispatchItem] = useState<BroadcastProDoc | null>(null);
  const [nowTick, setNowTick] = useState(() => Date.now());

  const loadAll = async () => {
    setLoading(true);
    setDirectoryLoading(true);
    setError(null);
    try {
      const [{ messes: allMesses }, list, tplList] = await Promise.all([
        fetchAllAdminUsersAndMesses(),
        fetchBroadcastsPro(),
        fetchBroadcastTemplates(),
      ]);
      setMesses(allMesses);
      setBroadcasts(list);
      setTemplates(tplList);
      setLoading(false);

      // Load recipient directory & real read stats in parallel without blocking main shell
      const [dir, stats] = await Promise.all([
        fetchRecipientUserDirectory(allMesses),
        fetchBroadcastDeliveryStats(list),
      ]);
      setDirectory(dir);
      setStatsMap(stats);
    } catch (err) {
      console.error('Failed to load Broadcast Pro data:', err);
      setError(
        bn
          ? 'ঘোষণা ও প্রাপকদের তথ্য লোড করা যায়নি।'
          : 'Failed to load broadcasts and recipient stats.'
      );
      setLoading(false);
    } finally {
      setDirectoryLoading(false);
    }
  };

  useEffect(() => {
    void loadAll();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    setDrafts(readLocalDrafts(actorEmail));
  }, [actorEmail]);

  useEffect(() => {
    const id = window.setInterval(() => setNowTick(Date.now()), 5_000);
    return () => window.clearInterval(id);
  }, []);

  useEffect(() => {
    if (!initialPrefill) return;
    setSegment(mapIncomingSegment(initialPrefill.segment));
    if (initialPrefill.messId) setSelectedMessId(initialPrefill.messId);
    if (initialPrefill.title) setTitle(initialPrefill.title);
    if (initialPrefill.body) setBody(initialPrefill.body);
    setSendMode('now');
    setFormError(null);
    onClearInitialPrefill?.();
  }, [initialPrefill, onClearInitialPrefill]);

  const activeMesses = useMemo(
    () => messes.filter((m) => !m.deactivated && !m.closed),
    [messes]
  );

  const availableAreas = useMemo(() => {
    const counts = new Map<string, number>();
    for (const m of activeMesses) {
      const area = normalizeCanonicalArea(m.area, lang, '');
      if (!area) continue;
      counts.set(area, (counts.get(area) ?? 0) + 1);
    }
    return Array.from(counts.entries())
      .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
      .map(([area, count]) => ({ area, count }));
  }, [activeMesses, lang]);

  const filteredMessOptions = useMemo(() => {
    const q = messQuery.trim().toLowerCase();
    if (!q) return activeMesses.slice(0, 40);
    return activeMesses
      .filter(
        (m) =>
          m.name.toLowerCase().includes(q) ||
          m.area.toLowerCase().includes(q) ||
          m.id.toLowerCase().includes(q)
      )
      .slice(0, 40);
  }, [activeMesses, messQuery]);

  const selectedMessObj = useMemo(
    () => activeMesses.find((m) => m.id === selectedMessId) ?? null,
    [activeMesses, selectedMessId]
  );

  const effectiveDeepLinkRaw =
    deepLinkPreset === '__custom__' ? customDeepLink : deepLinkPreset;
  const normalizedDeepLink = useMemo(
    () => normalizeBroadcastDeepLink(effectiveDeepLinkRaw),
    [effectiveDeepLinkRaw]
  );

  const liveAudience = useMemo(
    () =>
      resolveBroadcastRecipients({
        messes,
        directory,
        segment,
        area: segmentArea,
        singleMessId: selectedMessId,
      }),
    [messes, directory, segment, segmentArea, selectedMessId]
  );

  const scheduledForMs = useMemo(
    () => (sendMode === 'schedule' ? dhakaDateTimeToMs(scheduleDate, scheduleTime) : null),
    [sendMode, scheduleDate, scheduleTime]
  );

  // Real rate-limit state computed from loaded platformBroadcasts
  const rateLimit = useMemo(() => {
    const liveSends = broadcasts
      .filter((b) => b.status === 'sent' && !b.isTest)
      .map((b) => b.sentAtMs ?? b.createdAtMs ?? 0)
      .filter((ms) => ms > 0)
      .sort((a, b) => b - a);
    const sentLastHour = liveSends.filter((ms) => nowTick - ms < HOUR_MS).length;
    const latestMs = liveSends[0] ?? 0;
    const cooldownRemainingSec =
      latestMs > 0 && nowTick - latestMs < RATE_LIMIT_COOLDOWN_MS
        ? Math.ceil((RATE_LIMIT_COOLDOWN_MS - (nowTick - latestMs)) / 1000)
        : 0;
    const hourlyExceeded = sentLastHour >= RATE_LIMIT_MAX_PER_HOUR;
    const blocked = hourlyExceeded || cooldownRemainingSec > 0;
    return {
      sentLastHour,
      maxPerHour: RATE_LIMIT_MAX_PER_HOUR,
      cooldownRemainingSec,
      hourlyExceeded,
      blocked,
    };
  }, [broadcasts, nowTick]);

  const dispatchAudiencePreview = useMemo(() => {
    if (!confirmDispatchItem) return null;
    return resolveBroadcastRecipients({
      messes,
      directory,
      segment: confirmDispatchItem.segment,
      area: confirmDispatchItem.segmentArea ?? undefined,
      singleMessId: confirmDispatchItem.targetMessId ?? undefined,
    });
  }, [confirmDispatchItem, messes, directory]);

  // KPI aggregations from real Firestore docs
  const kpi = useMemo(() => {
    let sent = 0;
    let scheduled = 0;
    let dueNow = 0;
    let deliveredNotifs = 0;
    let readNotifs = 0;
    const now = Date.now();
    for (const b of broadcasts) {
      if (b.status === 'sent') {
        sent += 1;
        const st = statsMap[b.id];
        deliveredNotifs += st?.deliveredNotifs ?? b.deliveredNotifCount;
        readNotifs += st?.readNotifs ?? 0;
      } else if (b.status === 'scheduled') {
        scheduled += 1;
        if (b.scheduledForMs && b.scheduledForMs <= now) dueNow += 1;
      }
    }
    const readRate =
      deliveredNotifs > 0 ? Math.round((readNotifs / deliveredNotifs) * 100) : 0;
    return { sent, scheduled, dueNow, deliveredNotifs, readNotifs, readRate };
  }, [broadcasts, statsMap]);

  const filteredBroadcasts = useMemo(() => {
    return broadcasts.filter((b) => {
      const expired = isBroadcastExpired(b, todayYMD);
      if (historyFilter === 'all') return true;
      if (historyFilter === 'expired') return expired;
      if (historyFilter === 'sent') return b.status === 'sent' && !expired;
      return b.status === historyFilter;
    });
  }, [broadcasts, historyFilter, todayYMD]);

  const handleApplyTemplate = (id: string) => {
    setSelectedTemplateId(id);
    const tpl = templates.find((x) => x.id === id);
    if (!tpl) return;
    setTitle(tpl.title);
    setBody(tpl.body);
    setSegment(tpl.segment);
    setSegmentArea(tpl.segmentArea ?? '');
    setSendPush(tpl.sendPush);
    if (!tpl.deepLink) {
      setDeepLinkPreset('');
      setCustomDeepLink('');
    } else if (BROADCAST_DEEP_LINK_PRESETS.some((p) => p.route === tpl.deepLink)) {
      setDeepLinkPreset(tpl.deepLink);
      setCustomDeepLink('');
    } else {
      setDeepLinkPreset('__custom__');
      setCustomDeepLink(tpl.deepLink);
    }
    setFormError(null);
    showToast(bn ? 'টেমপ্লেট লোড হয়েছে।' : 'Template loaded.', 'success');
  };

  const handleSaveTemplate = async () => {
    setFormError(null);
    if (!templateName.trim() || !title.trim() || !body.trim()) {
      setFormError(
        bn
          ? 'টেমপ্লেটের নাম, শিরোনাম এবং বিবরণ লিখুন।'
          : 'Enter template name, title, and message body.'
      );
      return;
    }
    setSavingTemplate(true);
    try {
      const next = await saveBroadcastTemplate({
        existing: templates,
        template: {
          name: templateName,
          title,
          body,
          segment,
          segmentArea,
          deepLink: normalizedDeepLink ?? '',
          sendPush,
        },
        actorEmail,
      });
      setTemplates(next);
      setTemplateName('');
      setShowSaveTemplate(false);
      showToast(bn ? 'টেমপ্লেট সংরক্ষিত হয়েছে।' : 'Template saved.', 'success');
    } catch (err) {
      setFormError(
        getSafeUiErrorMessage(err, bn ? 'টেমপ্লেট সংরক্ষণ করা যায়নি।' : 'Failed to save template.')
      );
    } finally {
      setSavingTemplate(false);
    }
  };

  const handleDeleteTemplate = async () => {
    if (!selectedTemplateId) return;
    setDeletingTemplate(true);
    try {
      const next = await deleteBroadcastTemplate({
        existing: templates,
        templateId: selectedTemplateId,
        actorEmail,
      });
      setTemplates(next);
      setSelectedTemplateId('');
      showToast(bn ? 'টেমপ্লেট মুছে ফেলা হয়েছে।' : 'Template deleted.', 'success');
    } catch (err) {
      showToast(
        getSafeUiErrorMessage(err, bn ? 'টেমপ্লেট মোছা যায়নি।' : 'Failed to delete template.'),
        'error'
      );
    } finally {
      setDeletingTemplate(false);
    }
  };

  const handleTestSend = async () => {
    setFormError(null);
    if (!title.trim() || !body.trim()) {
      setFormError(
        bn
          ? 'টেস্ট পাঠানোর আগে শিরোনাম ও বিবরণ লিখুন।'
          : 'Enter a title and body before sending a test.'
      );
      return;
    }
    if (deepLinkPreset === '__custom__' && customDeepLink.trim() && !normalizedDeepLink) {
      setFormError(
        bn
          ? 'ডিপ লিংক অবশ্যই /app দিয়ে শুরু হতে হবে।'
          : 'Deep link must start with /app.'
      );
      return;
    }
    setTestingSend(true);
    try {
      await sendBroadcastTestToAdmin({
        title,
        body,
        deepLink: normalizedDeepLink,
        actorUid,
        actorEmail,
      });
      showToast(
        bn
          ? 'আপনার নোটিফিকেশন বেল-এ [TEST] বার্তা পাঠানো হয়েছে।'
          : 'Sent a [TEST] notification to your account.',
        'success'
      );
    } catch (err) {
      setFormError(
        getSafeUiErrorMessage(err, bn ? 'টেস্ট পাঠানো যায়নি।' : 'Failed to send test.')
      );
    } finally {
      setTestingSend(false);
    }
  };

  const handleSaveDraft = () => {
    if (!title.trim() && !body.trim()) {
      setFormError(bn ? 'ড্রাফট সেভ করতে শিরোনাম বা বিবরণ লিখুন।' : 'Enter a title or body to save a draft.');
      return;
    }
    const item: BroadcastLocalDraft = {
      id: `dr_${Date.now().toString(36)}`,
      title: title.trim(),
      body: body.trim(),
      segment,
      segmentArea,
      selectedMessId,
      deepLinkPreset,
      customDeepLink,
      expiresAt,
      sendPush,
      savedAtMs: Date.now(),
    };
    const next = [item, ...drafts].slice(0, 15);
    setDrafts(next);
    writeLocalDrafts(actorEmail, next);
    setFormError(null);
    showToast(bn ? 'ড্রাফট সংরক্ষিত হয়েছে ✓' : 'Draft saved ✓', 'success');
  };

  const handleLoadDraft = (d: BroadcastLocalDraft) => {
    setTitle(d.title);
    setBody(d.body);
    setSegment(d.segment);
    setSegmentArea(d.segmentArea);
    setSelectedMessId(d.selectedMessId);
    setDeepLinkPreset(d.deepLinkPreset);
    setCustomDeepLink(d.customDeepLink);
    setExpiresAt(d.expiresAt);
    setSendPush(d.sendPush);
    setSendMode('now');
    setFormError(null);
    showToast(bn ? 'ড্রাফট লোড হয়েছে।' : 'Draft loaded.', 'success');
  };

  const handleDeleteDraft = (id: string) => {
    const next = drafts.filter((x) => x.id !== id);
    setDrafts(next);
    writeLocalDrafts(actorEmail, next);
    showToast(bn ? 'ড্রাফট মুছে ফেলা হয়েছে।' : 'Draft removed.', 'success');
  };

  const validateBeforeSubmit = (): boolean => {
    setFormError(null);
    if (!title.trim() || !body.trim()) {
      setFormError(
        bn ? 'শিরোনাম ও ঘোষণার বিবরণ লিখুন।' : 'Please enter both title and message body.'
      );
      return false;
    }
    if (segment === 'area' && !segmentArea.trim()) {
      setFormError(bn ? 'একটি এলাকা বেছে নিন।' : 'Please select or enter an area.');
      return false;
    }
    if (segment === 'single' && !selectedMessObj) {
      setFormError(bn ? 'একটি নির্দিষ্ট মেস বেছে নিন।' : 'Please select a target mess.');
      return false;
    }
    if (deepLinkPreset === '__custom__' && customDeepLink.trim() && !normalizedDeepLink) {
      setFormError(
        bn
          ? 'ডিপ লিংক অবশ্যই /app দিয়ে শুরু হতে হবে (যেমন /app/meal)।'
          : 'Deep link must start with /app (e.g. /app/meal).'
      );
      return false;
    }
    if (liveAudience.messes.length === 0 && liveAudience.targetUids.length === 0) {
      setFormError(
        bn
          ? 'এই সেগমেন্টে কোনো সক্রিয় মেস বা ব্যবহারকারী পাওয়া যায়নি।'
          : 'No active messes or users match this segment.'
      );
      return false;
    }
    if (sendMode === 'schedule' && (!scheduledForMs || scheduledForMs <= Date.now() + 60_000)) {
      setFormError(
        bn
          ? 'ভবিষ্যতের একটি সঠিক তারিখ ও সময় (Asia/Dhaka) নির্বাচন করুন।'
          : 'Choose a valid future date & time (Asia/Dhaka).'
      );
      return false;
    }
    if (sendMode === 'now' && rateLimit.blocked) {
      setFormError(
        rateLimit.hourlyExceeded
          ? bn
            ? `নিরাপত্তা সীমা: প্রতি ঘণ্টায় সর্বোচ্চ ${rateLimit.maxPerHour}টি লাইভ ঘোষণা পাঠানো যাবে। এখন ড্রাফট বা শিডিউল করে রাখুন।`
            : `Rate limit reached: max ${rateLimit.maxPerHour} live broadcasts/hour. Save as draft or schedule instead.`
          : bn
            ? `দুর্ঘটনা এড়াতে ${rateLimit.cooldownRemainingSec} সেকেন্ড অপেক্ষা করুন।`
            : `Please wait ${rateLimit.cooldownRemainingSec}s before sending another live broadcast.`
      );
      return false;
    }
    return true;
  };

  const executeBroadcastSubmit = async () => {
    setConfirmSendOpen(false);
    setSending(true);
    try {
      const res = await createBroadcastPro({
        title,
        body,
        expiresAt: expiresAt || null,
        segment,
        segmentArea,
        targetMess: selectedMessObj,
        deepLink: normalizedDeepLink,
        sendPush,
        mode: sendMode,
        scheduledForMs,
        messes,
        directory,
        actorUid,
        actorEmail,
      });

      if (res.status === 'scheduled') {
        showToast(
          bn
            ? 'ঘোষণা নির্ধারিত (Scheduled) তালিকায় যুক্ত হয়েছে।'
            : 'Broadcast scheduled and added to pending queue.',
          'success'
        );
      } else {
        showToast(
          bn
            ? `${res.deliveredMesses}টি মেস ও ${res.deliveredNotifs}টি নোটিফিকেশনে ঘোষণা পাঠানো হয়েছে।`
            : `Sent to ${res.deliveredMesses} messes & ${res.deliveredNotifs} notifications.`,
          'success'
        );
      }

      setTitle('');
      setBody('');
      setExpiresAt('');
      setDeepLinkPreset('');
      setCustomDeepLink('');
      setSelectedTemplateId('');
      setSendMode('now');
      setNowTick(Date.now());
      await loadAll();
    } catch (err) {
      setFormError(
        getSafeUiErrorMessage(err, bn ? 'ঘোষণা পাঠানো যায়নি।' : 'Failed to submit broadcast.')
      );
    } finally {
      setSending(false);
    }
  };

  const handleSubmitBroadcast = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!validateBeforeSubmit()) return;
    if (sendMode === 'now') {
      setConfirmSendOpen(true);
      return;
    }
    await executeBroadcastSubmit();
  };

  const handleDispatchScheduled = async (b: BroadcastProDoc) => {
    if (rateLimit.blocked) {
      showToast(
        rateLimit.hourlyExceeded
          ? bn
            ? `রেট লিমিট: প্রতি ঘণ্টায় সর্বোচ্চ ${rateLimit.maxPerHour}টি লাইভ ঘোষণা পাঠানো যাবে।`
            : `Rate limit reached (${rateLimit.maxPerHour}/hr).`
          : bn
            ? `অনুগ্রহ করে ${rateLimit.cooldownRemainingSec} সেকেন্ড অপেক্ষা করুন।`
            : `Wait ${rateLimit.cooldownRemainingSec}s before dispatching.`,
        'error'
      );
      return;
    }
    setConfirmDispatchItem(null);
    setDispatchingId(b.id);
    try {
      const res = await dispatchScheduledBroadcast({
        broadcast: b,
        messes,
        directory,
        actorUid,
        actorEmail,
      });
      showToast(
        bn
          ? `${res.deliveredMesses}টি মেস ও ${res.deliveredNotifs}টি নোটিফিকেশনে পাঠানো হয়েছে।`
          : `Dispatched to ${res.deliveredMesses} messes & ${res.deliveredNotifs} notifications.`,
        'success'
      );
      setNowTick(Date.now());
      await loadAll();
    } catch (err) {
      showToast(
        getSafeUiErrorMessage(err, bn ? 'ঘোষণা পাঠানো যায়নি।' : 'Failed to dispatch broadcast.'),
        'error'
      );
    } finally {
      setDispatchingId(null);
    }
  };

  const handleDuplicate = (b: BroadcastProDoc) => {
    setTitle(b.title.replace(/^\[ম্যানেজার\]\s*/, ''));
    setBody(b.body);
    setSegment(b.segment);
    setSegmentArea(b.segmentArea ?? '');
    setSelectedMessId(b.targetMessId ?? '');
    setExpiresAt(b.expiresAt ?? '');
    setSendPush(b.sendPush);
    setSendMode('now');
    if (!b.deepLink) {
      setDeepLinkPreset('');
      setCustomDeepLink('');
    } else if (BROADCAST_DEEP_LINK_PRESETS.some((p) => p.route === b.deepLink)) {
      setDeepLinkPreset(b.deepLink);
      setCustomDeepLink('');
    } else {
      setDeepLinkPreset('__custom__');
      setCustomDeepLink(b.deepLink);
    }
    setFormError(null);
    window.scrollTo({ top: 0, behavior: 'smooth' });
    showToast(bn ? 'কম্পোজারে কপি করা হয়েছে।' : 'Duplicated into composer.', 'success');
  };

  const handleConfirmCancel = async () => {
    if (!cancellingItem) return;
    setCancelling(true);
    try {
      await cancelBroadcastPro({
        broadcast: cancellingItem,
        actorEmail,
      });
      showToast(
        cancellingItem.status === 'scheduled'
          ? bn
            ? 'নির্ধারিত ঘোষণা বাতিল করা হয়েছে।'
            : 'Scheduled broadcast cancelled.'
          : bn
            ? 'সক্রিয় ঘোষণা বাতিল করা হয়েছে।'
            : 'Active broadcast cancelled.',
        'success'
      );
      setCancellingItem(null);
      await loadAll();
    } catch (err) {
      showToast(
        getSafeUiErrorMessage(err, bn ? 'বাতিল করা যায়নি।' : 'Failed to cancel broadcast.'),
        'error'
      );
    } finally {
      setCancelling(false);
    }
  };

  const filterChips: Array<{ id: HistoryFilter; bn: string; en: string; count: number }> = [
    { id: 'all', bn: 'সবগুলো', en: 'All', count: broadcasts.length },
    {
      id: 'sent',
      bn: 'প্রেরিত',
      en: 'Sent',
      count: broadcasts.filter((b) => b.status === 'sent' && !isBroadcastExpired(b, todayYMD)).length,
    },
    {
      id: 'scheduled',
      bn: 'নির্ধারিত',
      en: 'Scheduled',
      count: broadcasts.filter((b) => b.status === 'scheduled').length,
    },
    {
      id: 'cancelled',
      bn: 'বাতিল',
      en: 'Cancelled',
      count: broadcasts.filter((b) => b.status === 'cancelled').length,
    },
    {
      id: 'expired',
      bn: 'মেয়াদোত্তীর্ণ',
      en: 'Expired',
      count: broadcasts.filter((b) => isBroadcastExpired(b, todayYMD)).length,
    },
  ];

  return (
    <div className="space-y-5">
      <AdminPageHeader
        title={bn ? 'ব্রডকাস্ট প্রো' : 'Broadcast Pro'}
        subtitle={
          bn
            ? 'সেগমেন্ট, শিডিউল (Asia/Dhaka), টেমপ্লেট, টেস্ট সেন্ড ও রিয়েল পঠন পরিসংখ্যান'
            : 'Targeted segments, Asia/Dhaka scheduling, templates, test send & real read tracking'
        }
        actions={
          <button
            type="button"
            onClick={() => void loadAll()}
            disabled={loading}
            className="min-h-[44px] sm:min-h-[40px] px-4 rounded-xl border border-[#DCE4DE] dark:border-[#24382F] bg-white dark:bg-[#13201A] text-sm font-bold text-[#14201A] dark:text-[#EAF2ED] hover:bg-[#F7F8F5] dark:hover:bg-[#1E2E26] inline-flex items-center justify-center gap-2 whitespace-nowrap cursor-pointer disabled:opacity-60"
          >
            <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
            <span>{bn ? 'রিফ্রেশ' : 'Refresh'}</span>
          </button>
        }
      />

      {error && (
        <div className="rounded-xl border border-[#F3C6C6] bg-[#FEF2F2] dark:bg-[#3A1616]/40 dark:border-[#7F1D1D] p-3.5 flex items-start gap-2.5 text-sm text-[#B42318] dark:text-[#FCA5A5]">
          <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
          <span>{error}</span>
        </div>
      )}

      {/* KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="rounded-2xl border border-[#DCE4DE] dark:border-[#24382F] bg-white dark:bg-[#13201A] p-4">
          <div className="text-xs font-semibold text-[#5B6B62] dark:text-[#9BB0A4]">
            {bn ? 'প্রেরিত ঘোষণা' : 'Sent Broadcasts'}
          </div>
          {loading ? (
            <div className="h-7 w-14 mt-2 rounded bg-[#EAF0EC] dark:bg-[#1E2E26] animate-pulse" />
          ) : (
            <div className="text-2xl font-extrabold text-[#14201A] dark:text-[#EAF2ED] mt-1 tabular-nums">
              {kpi.sent}
            </div>
          )}
        </div>

        <div className="rounded-2xl border border-[#DCE4DE] dark:border-[#24382F] bg-white dark:bg-[#13201A] p-4">
          <div className="text-xs font-semibold text-[#5B6B62] dark:text-[#9BB0A4]">
            {bn ? 'নির্ধারিত (পেন্ডিং)' : 'Scheduled Pending'}
          </div>
          {loading ? (
            <div className="h-7 w-14 mt-2 rounded bg-[#EAF0EC] dark:bg-[#1E2E26] animate-pulse" />
          ) : (
            <div className="flex items-baseline gap-2 mt-1">
              <span className="text-2xl font-extrabold text-[#14201A] dark:text-[#EAF2ED] tabular-nums">
                {kpi.scheduled}
              </span>
              {kpi.dueNow > 0 && (
                <span className="text-[11px] font-bold text-[#C2410C] dark:text-[#FDBA74] tabular-nums">
                  {bn ? `${kpi.dueNow}টি সময় হয়েছে` : `${kpi.dueNow} due`}
                </span>
              )}
            </div>
          )}
        </div>

        <div className="rounded-2xl border border-[#DCE4DE] dark:border-[#24382F] bg-white dark:bg-[#13201A] p-4">
          <div className="text-xs font-semibold text-[#5B6B62] dark:text-[#9BB0A4]">
            {bn ? 'পৌঁছেছে (নোটিফিকেশন)' : 'Delivered Notifs'}
          </div>
          {directoryLoading ? (
            <div className="h-7 w-16 mt-2 rounded bg-[#EAF0EC] dark:bg-[#1E2E26] animate-pulse" />
          ) : (
            <div className="text-2xl font-extrabold text-[#0B5D3B] dark:text-[#6EE7B7] mt-1 tabular-nums">
              {kpi.deliveredNotifs}
            </div>
          )}
        </div>

        <div className="rounded-2xl border border-[#DCE4DE] dark:border-[#24382F] bg-white dark:bg-[#13201A] p-4">
          <div className="text-xs font-semibold text-[#5B6B62] dark:text-[#9BB0A4]">
            {bn ? 'পড়া হয়েছে (Read)' : 'Real Read Count'}
          </div>
          {directoryLoading ? (
            <div className="h-7 w-20 mt-2 rounded bg-[#EAF0EC] dark:bg-[#1E2E26] animate-pulse" />
          ) : (
            <div className="flex items-baseline gap-2 mt-1">
              <span className="text-2xl font-extrabold text-[#14201A] dark:text-[#EAF2ED] tabular-nums">
                {kpi.readNotifs}
              </span>
              {kpi.deliveredNotifs > 0 && (
                <span className="text-xs font-bold text-[#0B5D3B] dark:text-[#6EE7B7] tabular-nums">
                  {kpi.readRate}%
                </span>
              )}
            </div>
          )}
        </div>
      </div>

      {/* Main 2-column grid */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        {/* LEFT: Composer */}
        <div className="lg:col-span-6 space-y-4">
          <form
            onSubmit={handleSubmitBroadcast}
            className="rounded-3xl border border-[#DCE4DE] dark:border-[#24382F] bg-white dark:bg-[#13201A] shadow-soft overflow-hidden"
          >
            {/* Deep Green Composer Banner */}
            <div className="bg-gradient-to-r from-[#0B5D3B] to-[#063D27] px-5 py-4 text-white flex items-center justify-between gap-2">
              <div className="flex items-center gap-3 min-w-0">
                <span className="w-10 h-10 rounded-2xl bg-white/15 flex items-center justify-center shrink-0">
                  <Megaphone className="w-5 h-5 text-[#FDBA74]" />
                </span>
                <div className="min-w-0">
                  <h2 className="text-base font-bold leading-tight truncate">
                    {bn ? 'নতুন ঘোষণা লিখুন' : 'Compose Broadcast'}
                  </h2>
                  <p className="text-[11px] text-white/75 mt-0.5 truncate">
                    {bn
                      ? 'প্রাপক নির্বাচন, শিরোনাম, বার্তা ও সময় নির্ধারণ করুন'
                      : 'Choose audience, message, and delivery schedule'}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowSaveTemplate((v) => !v)}
                className="min-h-[36px] px-3 rounded-xl text-xs font-bold text-white bg-white/12 hover:bg-white/22 border border-white/15 inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer transition-colors shrink-0"
              >
                <Bookmark className="w-3.5 h-3.5" />
                <span>{bn ? 'টেমপ্লেট সেভ' : 'Save Template'}</span>
              </button>
            </div>

            <div className="p-4 sm:p-5 space-y-5">

            {/* Templates Selector */}
            <div className="space-y-2">
              <div className="flex items-center gap-2">
                <select
                  aria-label={bn ? 'টেমপ্লেট নির্বাচন করুন' : 'Select template'}
                  value={selectedTemplateId}
                  onChange={(e) => handleApplyTemplate(e.target.value)}
                  className="flex-1 min-h-[42px] rounded-xl border border-[#DCE4DE] dark:border-[#24382F] bg-[#F7F8F5] dark:bg-[#0D1612] px-3 text-sm text-[#14201A] dark:text-[#EAF2ED] focus:outline-none focus:ring-2 focus:ring-[#0B5D3B]/30"
                >
                  <option value="">
                    {templates.length === 0
                      ? bn
                        ? 'সংরক্ষিত কোনো টেমপ্লেট নেই'
                        : 'No saved templates yet'
                      : bn
                        ? `সংরক্ষিত টেমপ্লেট (${templates.length})`
                        : `Reuse saved template (${templates.length})`}
                  </option>
                  {templates.map((tpl) => (
                    <option key={tpl.id} value={tpl.id}>
                      {tpl.name}
                    </option>
                  ))}
                </select>
                {selectedTemplateId && (
                  <button
                    type="button"
                    onClick={() => void handleDeleteTemplate()}
                    disabled={deletingTemplate}
                    title={bn ? 'টেমপ্লেট মুছুন' : 'Delete template'}
                    aria-label={bn ? 'টেমপ্লেট মুছুন' : 'Delete template'}
                    className="min-w-[42px] min-h-[42px] rounded-xl border border-[#F3C6C6] text-[#B42318] hover:bg-[#FEF2F2] dark:hover:bg-[#3A1616]/40 flex items-center justify-center cursor-pointer disabled:opacity-60"
                  >
                    {deletingTemplate ? (
                      <Loader2 className="w-4 h-4 animate-spin" />
                    ) : (
                      <Trash2 className="w-4 h-4" />
                    )}
                  </button>
                )}
              </div>

              {showSaveTemplate && (
                <div className="rounded-xl bg-[#F7F8F5] dark:bg-[#0D1612] border border-[#DCE4DE] dark:border-[#24382F] p-3 flex flex-col sm:flex-row gap-2">
                  <input
                    type="text"
                    value={templateName}
                    onChange={(e) => setTemplateName(e.target.value)}
                    placeholder={bn ? 'টেমপ্লেটের নাম (যেমন: মাসের শেষ রিমাইন্ডার)' : 'Template name'}
                    maxLength={80}
                    className="flex-1 min-h-[40px] rounded-lg border border-[#DCE4DE] dark:border-[#24382F] bg-white dark:bg-[#13201A] px-3 text-sm text-[#14201A] dark:text-[#EAF2ED]"
                  />
                  <button
                    type="button"
                    onClick={() => void handleSaveTemplate()}
                    disabled={savingTemplate}
                    className="min-h-[40px] px-4 rounded-lg bg-[#0B5D3B] text-white text-xs font-bold hover:bg-[#063D27] whitespace-nowrap cursor-pointer disabled:opacity-60"
                  >
                    {savingTemplate ? (bn ? 'সেভ হচ্ছে...' : 'Saving...') : bn ? 'সংরক্ষণ' : 'Save'}
                  </button>
                </div>
              )}
            </div>

            {/* Segment Selector */}
            <div className="space-y-2">
              <label className="block text-xs font-bold text-[#14201A] dark:text-[#EAF2ED]">
                {bn ? 'প্রাপক সেগমেন্ট' : 'Target Segment'}
              </label>
              <div className="grid grid-cols-2 gap-2">
                {BROADCAST_SEGMENT_OPTIONS.map((opt) => {
                  const active = segment === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => {
                        setSegment(opt.id);
                        setFormError(null);
                      }}
                      className={`min-h-[44px] px-3 py-2 rounded-xl border text-left transition-colors cursor-pointer ${
                        active
                          ? 'border-[#0B5D3B] bg-[#EAF4EE] dark:bg-[#0B5D3B]/25 text-[#063D27] dark:text-[#6EE7B7]'
                          : 'border-[#DCE4DE] dark:border-[#24382F] bg-white dark:bg-[#0D1612] text-[#14201A] dark:text-[#EAF2ED] hover:bg-[#F7F8F5] dark:hover:bg-[#1E2E26]'
                      }`}
                    >
                      <div className="text-xs font-extrabold leading-tight">
                        {bn ? opt.bn : opt.en}
                      </div>
                      <div className="text-[10px] text-[#5B6B62] dark:text-[#9BB0A4] mt-0.5 line-clamp-1">
                        {bn ? opt.hintBn : opt.hintEn}
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Area Picker */}
            {segment === 'area' && (
              <div className="space-y-1.5">
                <label className="block text-xs font-bold text-[#14201A] dark:text-[#EAF2ED]">
                  {bn ? 'এলাকা লিখুন বা বেছে নিন' : 'Select or type area'}
                </label>
                <input
                  type="text"
                  list="broadcast-area-options"
                  value={segmentArea}
                  onChange={(e) => setSegmentArea(e.target.value)}
                  placeholder={bn ? 'যেমন: মিরপুর, উত্তরা, ধানমন্ডি' : 'e.g. Mirpur, Uttara'}
                  className="w-full min-h-[44px] rounded-xl border border-[#DCE4DE] dark:border-[#24382F] bg-white dark:bg-[#0D1612] px-3 text-sm text-[#14201A] dark:text-[#EAF2ED]"
                />
                <datalist id="broadcast-area-options">
                  {availableAreas.map((a) => (
                    <option key={a.area} value={a.area}>
                      {a.area} ({a.count})
                    </option>
                  ))}
                </datalist>
              </div>
            )}

            {/* Single Mess Picker */}
            {segment === 'single' && (
              <div className="space-y-2">
                <label className="block text-xs font-bold text-[#14201A] dark:text-[#EAF2ED]">
                  {bn ? 'নির্দিষ্ট মেস বেছে নিন' : 'Choose Target Mess'}
                </label>
                <input
                  type="text"
                  value={messQuery}
                  onChange={(e) => setMessQuery(e.target.value)}
                  placeholder={bn ? 'মেসের নাম বা এলাকা খুঁজুন...' : 'Search mess name or area...'}
                  className="w-full min-h-[40px] rounded-xl border border-[#DCE4DE] dark:border-[#24382F] bg-[#F7F8F5] dark:bg-[#0D1612] px-3 text-sm text-[#14201A] dark:text-[#EAF2ED]"
                />
                <select
                  value={selectedMessId}
                  onChange={(e) => setSelectedMessId(e.target.value)}
                  className="w-full min-h-[44px] rounded-xl border border-[#DCE4DE] dark:border-[#24382F] bg-white dark:bg-[#0D1612] px-3 text-sm text-[#14201A] dark:text-[#EAF2ED]"
                >
                  <option value="">{bn ? '-- মেস নির্বাচন করুন --' : '-- Select a mess --'}</option>
                  {filteredMessOptions.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.name} {m.area ? `(${m.area})` : ''}
                    </option>
                  ))}
                </select>
              </div>
            )}

            {/* Live Recipient Preview */}
            <div className="rounded-xl border border-[#CFE3D6] dark:border-[#244434] bg-[#F4F9F5] dark:bg-[#0D1C15] p-3.5 space-y-2">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-extrabold text-[#063D27] dark:text-[#6EE7B7] flex items-center gap-1.5">
                  <Users className="w-4 h-4" />
                  {bn ? 'লাইভ প্রাপক হিসাব' : 'Live Recipient Preview'}
                </span>
                <span className="text-[11px] font-semibold text-[#5B6B62] dark:text-[#9BB0A4]">
                  {formatBroadcastSegmentLabel(segment, segmentArea, selectedMessObj?.name, lang)}
                </span>
              </div>
              {loading || directoryLoading ? (
                <div className="grid grid-cols-3 gap-2 pt-1">
                  <div className="h-10 rounded-lg bg-white/70 dark:bg-[#13201A] animate-pulse" />
                  <div className="h-10 rounded-lg bg-white/70 dark:bg-[#13201A] animate-pulse" />
                  <div className="h-10 rounded-lg bg-white/70 dark:bg-[#13201A] animate-pulse" />
                </div>
              ) : (
                <div className="grid grid-cols-3 gap-2 text-center">
                  <div className="rounded-lg bg-white dark:bg-[#13201A] py-2 px-1">
                    <div className="text-base font-extrabold text-[#14201A] dark:text-[#EAF2ED] tabular-nums">
                      {liveAudience.messes.length}
                    </div>
                    <div className="text-[10px] font-semibold text-[#5B6B62] dark:text-[#9BB0A4]">
                      {bn ? 'মেস' : 'Messes'}
                    </div>
                  </div>
                  <div className="rounded-lg bg-white dark:bg-[#13201A] py-2 px-1">
                    <div className="text-base font-extrabold text-[#0B5D3B] dark:text-[#6EE7B7] tabular-nums">
                      {liveAudience.targetUids.length}
                    </div>
                    <div className="text-[10px] font-semibold text-[#5B6B62] dark:text-[#9BB0A4]">
                      {bn ? 'ইউজার' : 'Users'}
                    </div>
                  </div>
                  <div className="rounded-lg bg-white dark:bg-[#13201A] py-2 px-1">
                    <div className="text-base font-extrabold text-[#C2410C] dark:text-[#FDBA74] tabular-nums">
                      {liveAudience.pushEligibleCount}
                    </div>
                    <div className="text-[10px] font-semibold text-[#5B6B62] dark:text-[#9BB0A4]">
                      {bn ? 'পুশ প্রস্তুত' : 'Push Ready'}
                    </div>
                  </div>
                </div>
              )}
              {!loading && !directoryLoading && (
                <div className="text-[11px] text-[#5B6B62] dark:text-[#9BB0A4] tabular-nums">
                  {bn
                    ? `ম্যানেজার: ${liveAudience.managerUids.length} • সদস্য: ${liveAudience.memberUids.length}`
                    : `Managers: ${liveAudience.managerUids.length} • Members: ${liveAudience.memberUids.length}`}
                </div>
              )}
            </div>

            {/* Title */}
            <div className="space-y-1.5">
              <div className="flex items-center justify-between text-xs font-bold text-[#14201A] dark:text-[#EAF2ED]">
                <label htmlFor="broadcast-title">{bn ? 'শিরোনাম' : 'Title'}</label>
                <span className="font-medium text-[#5B6B62] dark:text-[#9BB0A4] tabular-nums">
                  {title.length}/150
                </span>
              </div>
              <input
                id="broadcast-title"
                type="text"
                maxLength={150}
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder={bn ? 'যেমন: গুরুত্বপূর্ণ রক্ষণাবেক্ষণ নোটিশ' : 'e.g. Important update for all messes'}
                className="w-full min-h-[44px] rounded-xl border border-[#DCE4DE] dark:border-[#24382F] bg-white dark:bg-[#0D1612] px-3 text-sm text-[#14201A] dark:text-[#EAF2ED]"
              />
            </div>

            {/* Body */}
            <div className="space-y-1.5">
              <div className="flex items-center justify-between text-xs font-bold text-[#14201A] dark:text-[#EAF2ED]">
                <label htmlFor="broadcast-body">{bn ? 'বার্তার বিবরণ' : 'Message Body'}</label>
                <span className="font-medium text-[#5B6B62] dark:text-[#9BB0A4] tabular-nums">
                  {body.length}/2000
                </span>
              </div>
              <textarea
                id="broadcast-body"
                rows={4}
                maxLength={2000}
                value={body}
                onChange={(e) => setBody(e.target.value)}
                placeholder={
                  bn ? 'ব্যবহারকারীদের উদ্দেশ্যে স্পষ্ট বার্তা লিখুন...' : 'Write a clear announcement...'
                }
                className="w-full rounded-xl border border-[#DCE4DE] dark:border-[#24382F] bg-white dark:bg-[#0D1612] p-3 text-sm text-[#14201A] dark:text-[#EAF2ED] resize-y"
              />
            </div>

            {/* Deep Link & Expiry */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <label className="text-xs font-bold text-[#14201A] dark:text-[#EAF2ED] flex items-center gap-1">
                  <Link2 className="w-3.5 h-3.5" />
                  {bn ? 'ডিপ লিংক (ঐচ্ছিক)' : 'Deep Link (Optional)'}
                </label>
                <select
                  value={deepLinkPreset}
                  onChange={(e) => setDeepLinkPreset(e.target.value)}
                  className="w-full min-h-[42px] rounded-xl border border-[#DCE4DE] dark:border-[#24382F] bg-white dark:bg-[#0D1612] px-3 text-sm text-[#14201A] dark:text-[#EAF2ED]"
                >
                  {BROADCAST_DEEP_LINK_PRESETS.map((p) => (
                    <option key={p.route || 'none'} value={p.route}>
                      {bn ? p.bn : p.en}
                    </option>
                  ))}
                  <option value="__custom__">
                    {bn ? 'কাস্টম /app/... লিংক' : 'Custom /app/... route'}
                  </option>
                </select>
              </div>

              <div className="space-y-1.5">
                <label
                  htmlFor="broadcast-expires"
                  className="block text-xs font-bold text-[#14201A] dark:text-[#EAF2ED]"
                >
                  {bn ? 'মেয়াদ শেষ (ঐচ্ছিক)' : 'Expires On (Optional)'}
                </label>
                <input
                  id="broadcast-expires"
                  type="date"
                  min={todayYMD}
                  value={expiresAt}
                  onChange={(e) => setExpiresAt(e.target.value)}
                  className="w-full min-h-[42px] rounded-xl border border-[#DCE4DE] dark:border-[#24382F] bg-white dark:bg-[#0D1612] px-3 text-sm text-[#14201A] dark:text-[#EAF2ED]"
                />
              </div>
            </div>

            {deepLinkPreset === '__custom__' && (
              <input
                type="text"
                value={customDeepLink}
                onChange={(e) => setCustomDeepLink(e.target.value)}
                placeholder="/app/meal"
                maxLength={120}
                className="w-full min-h-[42px] rounded-xl border border-[#DCE4DE] dark:border-[#24382F] bg-white dark:bg-[#0D1612] px-3 text-sm font-mono text-[#14201A] dark:text-[#EAF2ED]"
              />
            )}

            {/* Channels */}
            <div className="rounded-xl border border-[#DCE4DE] dark:border-[#24382F] bg-[#F7F8F5] dark:bg-[#0D1612] p-3 space-y-2.5">
              <div className="text-xs font-bold text-[#14201A] dark:text-[#EAF2ED]">
                {bn ? 'পাঠানোর মাধ্যম' : 'Delivery Channels'}
              </div>
              <div className="flex items-center justify-between text-xs text-[#14201A] dark:text-[#EAF2ED]">
                <span className="flex items-center gap-2 font-semibold">
                  <CheckCircle2 className="w-4 h-4 text-[#0B5D3B] dark:text-[#6EE7B7]" />
                  {bn ? 'ইন-অ্যাপ নোটিশ + নোটিফিকেশন বেল' : 'In-app notice + Notification Bell'}
                </span>
                <span className="text-[11px] font-bold text-[#0B5D3B] dark:text-[#6EE7B7]">
                  {bn ? 'চালু' : 'Always ON'}
                </span>
              </div>
              <label className="flex items-center justify-between gap-2 text-xs text-[#14201A] dark:text-[#EAF2ED] cursor-pointer">
                <span className="flex items-center gap-2 font-semibold">
                  <Bell className="w-4 h-4 text-[#F97316]" />
                  {bn
                    ? `পুশ নোটিফিকেশন (${liveAudience.pushEligibleCount}টি ডিভাইস প্রস্তুত)`
                    : `Push if enabled (${liveAudience.pushEligibleCount} devices ready)`}
                </span>
                <input
                  type="checkbox"
                  checked={sendPush}
                  onChange={(e) => setSendPush(e.target.checked)}
                  className="w-4 h-4 accent-[#0B5D3B]"
                />
              </label>
            </div>

            {/* Schedule Mode */}
            <div className="space-y-2.5">
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => setSendMode('now')}
                  className={`min-h-[42px] px-3 rounded-xl border text-xs font-bold inline-flex items-center justify-center gap-1.5 whitespace-nowrap cursor-pointer ${
                    sendMode === 'now'
                      ? 'border-[#0B5D3B] bg-[#0B5D3B] text-white'
                      : 'border-[#DCE4DE] dark:border-[#24382F] text-[#14201A] dark:text-[#EAF2ED]'
                  }`}
                >
                  <Clock className="w-3.5 h-3.5" />
                  {bn ? 'তাৎক্ষণিক' : 'Immediate'}
                </button>
                <button
                  type="button"
                  onClick={() => setSendMode('schedule')}
                  className={`min-h-[42px] px-3 rounded-xl border text-xs font-bold inline-flex items-center justify-center gap-1.5 whitespace-nowrap cursor-pointer ${
                    sendMode === 'schedule'
                      ? 'border-[#F97316] bg-[#F97316] text-white'
                      : 'border-[#DCE4DE] dark:border-[#24382F] text-[#14201A] dark:text-[#EAF2ED]'
                  }`}
                >
                  <CalendarClock className="w-3.5 h-3.5" />
                  {bn ? 'নির্ধারিত সময়ে' : 'Scheduled'}
                </button>
              </div>

              {sendMode === 'schedule' && (
                <div className="rounded-xl border border-[#FDBA74]/60 bg-[#FFF7ED] dark:bg-[#3A220E]/40 p-3 space-y-2">
                  <div className="text-[11px] font-bold text-[#C2410C] dark:text-[#FDBA74] flex items-center gap-1.5">
                    <Clock className="w-3.5 h-3.5" />
                    {bn ? 'সময় অঞ্চল: Asia/Dhaka (UTC+6)' : 'Timezone: Asia/Dhaka (UTC+6)'}
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    <input
                      type="date"
                      min={todayYMD}
                      value={scheduleDate}
                      onChange={(e) => setScheduleDate(e.target.value)}
                      className="min-h-[40px] rounded-lg border border-[#FDBA74]/60 bg-white dark:bg-[#13201A] px-2.5 text-sm text-[#14201A] dark:text-[#EAF2ED]"
                    />
                    <input
                      type="time"
                      value={scheduleTime}
                      onChange={(e) => setScheduleTime(e.target.value)}
                      className="min-h-[40px] rounded-lg border border-[#FDBA74]/60 bg-white dark:bg-[#13201A] px-2.5 text-sm text-[#14201A] dark:text-[#EAF2ED]"
                    />
                  </div>
                  <p className="text-[11px] text-[#7C2D12] dark:text-[#FED7AA] leading-relaxed">
                    {scheduledForMs
                      ? bn
                        ? `নির্ধারিত: ${formatDhakaDateTime(scheduledForMs)} (পেন্ডিং তালিকায় থাকবে; সময় হলে অ্যাডমিন প্যানেল থেকে 'এখনই পাঠান' বাটনে ডিসপ্যাচ করবেন)`
                        : `Scheduled: ${formatDhakaDateTime(scheduledForMs)} (stays pending until dispatched from this panel)`
                      : bn
                        ? 'সঠিক তারিখ ও সময় দিন।'
                        : 'Select valid date and time.'}
                  </p>
                </div>
              )}
            </div>

            {/* Rate-limit quota strip */}
            <div
              className={`rounded-xl border px-3 py-2 flex flex-wrap items-center justify-between gap-2 text-[11px] font-semibold ${
                rateLimit.blocked
                  ? 'border-[#FDBA74] bg-[#FFF7ED] text-[#C2410C] dark:bg-[#3A220E]/40 dark:text-[#FDBA74]'
                  : 'border-[#DCE4DE] dark:border-[#24382F] bg-[#F7F8F5] dark:bg-[#0D1612] text-[#5B6B62] dark:text-[#9BB0A4]'
              }`}
            >
              <span className="inline-flex items-center gap-1.5">
                <ShieldAlert className="w-3.5 h-3.5 shrink-0" />
                {rateLimit.blocked
                  ? rateLimit.hourlyExceeded
                    ? bn
                      ? 'ঘণ্টার সর্বোচ্চ সীমা পূর্ণ (শিডিউল বা ড্রাফট করুন)'
                      : 'Hourly limit reached (draft or schedule allowed)'
                    : bn
                      ? `নিরাপত্তা কুলডাউন: ${rateLimit.cooldownRemainingSec} সে.`
                      : `Safety cooldown: ${rateLimit.cooldownRemainingSec}s`
                  : bn
                    ? 'দুর্ঘটনামূলক পাঠানো রোধ ও রেট-লিমিট সক্রিয়'
                    : 'Confirm-before-send & rate limit active'}
              </span>
              <span className="tabular-nums font-bold">
                {rateLimit.sentLastHour}/{rateLimit.maxPerHour} {bn ? '/ঘণ্টা' : '/hr'}
              </span>
            </div>

            {formError && (
              <div className="rounded-xl border border-[#F3C6C6] bg-[#FEF2F2] dark:bg-[#3A1616]/40 p-3 flex items-start gap-2 text-xs font-semibold text-[#B42318] dark:text-[#FCA5A5]">
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                <span>{formError}</span>
              </div>
            )}

            {/* Submit Actions */}
            <div className="flex flex-wrap gap-2 pt-1">
              <button
                type="button"
                onClick={handleSaveDraft}
                disabled={sending || testingSend}
                className="min-h-[44px] px-3.5 rounded-xl border border-[#DCE4DE] dark:border-[#24382F] bg-white dark:bg-[#0D1612] text-xs font-bold text-[#14201A] dark:text-[#EAF2ED] hover:bg-[#F7F8F5] dark:hover:bg-[#1E2E26] inline-flex items-center justify-center gap-1.5 whitespace-nowrap cursor-pointer disabled:opacity-60"
              >
                <FileEdit className="w-3.5 h-3.5 text-[#0B5D3B] dark:text-[#6EE7B7]" />
                <span>{bn ? 'ড্রাফট সেভ' : 'Save Draft'}</span>
              </button>
              <button
                type="button"
                onClick={() => void handleTestSend()}
                disabled={testingSend || sending}
                className="min-h-[44px] px-3.5 rounded-xl border border-[#DCE4DE] dark:border-[#24382F] bg-white dark:bg-[#0D1612] text-xs font-bold text-[#14201A] dark:text-[#EAF2ED] hover:bg-[#F7F8F5] dark:hover:bg-[#1E2E26] inline-flex items-center justify-center gap-1.5 whitespace-nowrap cursor-pointer disabled:opacity-60"
              >
                {testingSend ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <FlaskConical className="w-3.5 h-3.5 text-[#F97316]" />
                )}
                <span>{bn ? 'টেস্ট সেন্ড' : 'Test Send'}</span>
              </button>
              <button
                type="submit"
                disabled={sending || testingSend || directoryLoading || (sendMode === 'now' && rateLimit.blocked)}
                className="flex-1 min-w-[160px] min-h-[44px] px-4 rounded-xl bg-[#0B5D3B] hover:bg-[#063D27] text-white text-sm font-bold inline-flex items-center justify-center gap-2 whitespace-nowrap cursor-pointer disabled:opacity-60"
              >
                {sending ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : sendMode === 'schedule' ? (
                  <CalendarClock className="w-4 h-4" />
                ) : (
                  <Send className="w-4 h-4" />
                )}
                <span>
                  {sending
                    ? bn
                      ? 'প্রক্রিয়াকরণ...'
                      : 'Processing...'
                    : sendMode === 'schedule'
                      ? bn
                        ? 'শিডিউল সংরক্ষণ'
                        : 'Schedule Broadcast'
                      : bn
                        ? `পাঠান (${liveAudience.targetUids.length} জন)`
                        : `Send (${liveAudience.targetUids.length} users)`}
                </span>
              </button>
            </div>
            </div>
          </form>

          {/* Local Saved Drafts */}
          {drafts.length > 0 && (
            <div className="rounded-2xl border border-[#DCE4DE] dark:border-[#24382F] bg-white dark:bg-[#13201A] p-4 space-y-2.5">
              <div className="flex items-center justify-between">
                <div className="text-xs font-extrabold text-[#14201A] dark:text-[#EAF2ED] flex items-center gap-1.5">
                  <FileEdit className="w-3.5 h-3.5 text-[#0B5D3B] dark:text-[#6EE7B7]" />
                  {bn ? `সংরক্ষিত ড্রাফট (${drafts.length})` : `Saved Drafts (${drafts.length})`}
                </div>
                <span className="text-[10px] text-[#5B6B62] dark:text-[#9BB0A4]">
                  {bn ? 'পাঠানো হয়নি' : 'Not sent'}
                </span>
              </div>
              <div className="divide-y divide-[#EAF0EC] dark:divide-[#24382F]">
                {drafts.map((d) => (
                  <div key={d.id} className="py-2 flex items-center justify-between gap-2">
                    <div className="min-w-0 flex-1">
                      <div className="text-xs font-bold text-[#14201A] dark:text-[#EAF2ED] truncate">
                        {d.title || (bn ? '(শিরোনামহীন ড্রাফট)' : '(Untitled draft)')}
                      </div>
                      <div className="text-[10px] text-[#5B6B62] dark:text-[#9BB0A4] truncate">
                        {formatBroadcastSegmentLabel(d.segment, d.segmentArea, null, lang)} ·{' '}
                        {formatDhakaDateTime(d.savedAtMs)}
                      </div>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={() => handleLoadDraft(d)}
                        className="min-h-[32px] px-2.5 rounded-lg bg-[#EAF4EE] dark:bg-[#1B2C24] text-[#0B5D3B] dark:text-[#6EE7B7] text-[11px] font-bold cursor-pointer"
                      >
                        {bn ? 'লোড' : 'Load'}
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDeleteDraft(d.id)}
                        aria-label={bn ? 'ড্রাফট মুছুন' : 'Delete draft'}
                        className="min-h-[32px] px-2 rounded-lg text-[#B42318] hover:bg-[#FEF2F2] dark:hover:bg-[#3A1616]/40 cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Polished Mobile Notification Preview */}
          <div className="rounded-3xl border border-[#DCE4DE] dark:border-[#24382F] bg-white dark:bg-[#13201A] shadow-soft p-4 sm:p-5 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-bold text-[#415349] dark:text-[#B9CABC]">
                {bn ? 'লাইভ ইউজার নোটিফিকেশন প্রিভিউ' : 'Live In-App Notification Preview'}
              </span>
              <span className="text-[11px] font-semibold text-[#0B5D3B] dark:text-[#6EE7B7] tabular-nums">
                {liveAudience.targetUids.length} {bn ? 'জন প্রাপক' : 'recipients'}
              </span>
            </div>
            <div className="rounded-2xl border border-[#0B5D3B]/20 bg-gradient-to-br from-[#EAF4EE]/75 to-white dark:from-[#0B5D3B]/25 dark:to-[#13201A] p-4 flex items-start gap-3 shadow-xs">
              <span className="w-10 h-10 rounded-xl bg-[#0B5D3B] text-white flex items-center justify-center shrink-0 shadow-xs">
                <Megaphone className="w-4 h-4 text-[#FDBA74]" />
              </span>
              <div className="min-w-0 flex-1">
                <div className="text-[15px] font-bold text-[#14201A] dark:text-[#EAF2ED] leading-snug break-words">
                  {title.trim() || (bn ? 'ঘোষণার শিরোনাম এখানে দেখাবে' : 'Broadcast title appears here')}
                </div>
                <p className="text-xs text-[#415349] dark:text-[#B9CABC] mt-1 line-clamp-3 break-words leading-relaxed">
                  {body.trim() ||
                    (bn
                      ? 'ইউজাররা নোটিফিকেশন বেল-এ এই বার্তা দেখতে ও পড়েছি চিহ্নিত করতে পারবেন।'
                      : 'Users will see this in their Notification Bell and can mark it read.')}
                </p>
                <div className="flex flex-wrap items-center gap-2 mt-2 text-[11px] font-bold">
                  <span className="rounded-lg bg-[#FFF7ED] dark:bg-[#F97316]/20 px-2 py-0.5 text-[#C2410C] dark:text-[#FDBA74]">
                    {bn ? 'ঘোষণা' : 'Announcement'}
                  </span>
                  {sendMode === 'schedule' && scheduledForMs && (
                    <span className="rounded-lg bg-[#FEFCE8] dark:bg-[#3A300E]/60 px-2 py-0.5 text-[#A16207] dark:text-[#FDE047]">
                      {formatDhakaDateTime(scheduledForMs)}
                    </span>
                  )}
                  {normalizedDeepLink && (
                    <span className="text-[#0B5D3B] dark:text-[#6EE7B7] font-mono">
                      {normalizedDeepLink} →
                    </span>
                  )}
                </div>
              </div>
            </div>
          </div>
        </div>

        {/* RIGHT: History & Delivery/Read Stats */}
        <div className="lg:col-span-6 space-y-3">
          {/* Status filter chips */}
          <div className="flex flex-wrap items-center gap-1.5">
            {filterChips.map((chip) => {
              const active = historyFilter === chip.id;
              return (
                <button
                  key={chip.id}
                  type="button"
                  onClick={() => setHistoryFilter(chip.id)}
                  className={`min-h-[38px] px-3.5 rounded-xl border text-xs font-bold inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
                    active
                      ? 'border-[#0B5D3B] bg-[#0B5D3B] text-white'
                      : 'border-[#DCE4DE] dark:border-[#24382F] bg-white dark:bg-[#13201A] text-[#14201A] dark:text-[#EAF2ED] hover:bg-[#F7F8F5] dark:hover:bg-[#1E2E26]'
                  }`}
                >
                  <span>{bn ? chip.bn : chip.en}</span>
                  <span
                    className={`tabular-nums ${
                      active ? 'text-white/85' : 'text-[#5B6B62] dark:text-[#9BB0A4]'
                    }`}
                  >
                    {chip.count}
                  </span>
                </button>
              );
            })}
          </div>

          {loading ? (
            <div className="space-y-3">
              {[1, 2, 3].map((k) => (
                <div
                  key={k}
                  className="rounded-2xl border border-[#DCE4DE] dark:border-[#24382F] bg-white dark:bg-[#13201A] p-4 space-y-3"
                >
                  <div className="h-4 w-32 rounded bg-[#EAF0EC] dark:bg-[#1E2E26] animate-pulse" />
                  <div className="h-5 w-3/4 rounded bg-[#EAF0EC] dark:bg-[#1E2E26] animate-pulse" />
                  <div className="h-12 w-full rounded bg-[#EAF0EC] dark:bg-[#1E2E26] animate-pulse" />
                </div>
              ))}
            </div>
          ) : filteredBroadcasts.length === 0 ? (
            <div className="rounded-2xl border border-[#DCE4DE] dark:border-[#24382F] bg-white dark:bg-[#13201A] px-6 py-12 text-center space-y-2">
              <Megaphone className="w-8 h-8 text-[#9BB0A4] mx-auto" />
              <div className="text-sm font-bold text-[#14201A] dark:text-[#EAF2ED]">
                {bn ? 'এই তালিকায় কোনো ঘোষণা নেই' : 'No broadcasts in this filter'}
              </div>
              <p className="text-xs text-[#5B6B62] dark:text-[#9BB0A4]">
                {bn
                  ? 'নতুন ঘোষণা পাঠান বা ভবিষ্যতের জন্য শিডিউল করুন।'
                  : 'Send a new announcement or schedule one for later.'}
              </p>
            </div>
          ) : (
            <div className="space-y-3">
              {filteredBroadcasts.map((b) => {
                const expired = isBroadcastExpired(b, todayYMD);
                const isDue =
                  b.status === 'scheduled' &&
                  Boolean(b.scheduledForMs && b.scheduledForMs <= Date.now());
                const st = statsMap[b.id] ?? {
                  deliveredNotifs: b.deliveredNotifCount,
                  readNotifs: 0,
                  noticeSeenCount: 0,
                };
                const readPct =
                  st.deliveredNotifs > 0
                    ? Math.round((st.readNotifs / st.deliveredNotifs) * 100)
                    : 0;

                const statusBadge =
                  b.status === 'cancelled'
                    ? {
                        label: bn ? 'বাতিল' : 'Cancelled',
                        cls: 'bg-[#FEF2F2] text-[#B42318] dark:bg-[#3A1616]/60 dark:text-[#FCA5A5]',
                      }
                    : b.status === 'scheduled'
                      ? isDue
                        ? {
                            label: bn ? 'সময় হয়েছে' : 'Due Now',
                            cls: 'bg-[#FFF7ED] text-[#C2410C] dark:bg-[#3A220E]/60 dark:text-[#FDBA74]',
                          }
                        : {
                            label: bn ? 'নির্ধারিত' : 'Scheduled',
                            cls: 'bg-[#FEFCE8] text-[#A16207] dark:bg-[#3A300E]/60 dark:text-[#FDE047]',
                          }
                      : expired
                        ? {
                            label: bn ? 'মেয়াদোত্তীর্ণ' : 'Expired',
                            cls: 'bg-[#F1F5F2] text-[#5B6B62] dark:bg-[#1E2E26] dark:text-[#9BB0A4]',
                          }
                        : {
                            label: bn ? 'প্রেরিত' : 'Sent',
                            cls: 'bg-[#EAF4EE] text-[#0B5D3B] dark:bg-[#0B5D3B]/30 dark:text-[#6EE7B7]',
                          };

                return (
                  <div
                    key={b.id}
                    className="rounded-2xl border border-[#DCE4DE] dark:border-[#24382F] bg-white dark:bg-[#13201A] p-4 space-y-3"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-2">
                        <span
                          className={`rounded-lg px-2 py-0.5 text-[11px] font-bold ${statusBadge.cls}`}
                        >
                          {statusBadge.label}
                        </span>
                        <span className="rounded-lg bg-[#F7F8F5] dark:bg-[#1E2E26] px-2 py-0.5 text-[11px] font-semibold text-[#14201A] dark:text-[#EAF2ED]">
                          {formatBroadcastSegmentLabel(
                            b.segment,
                            b.segmentArea,
                            b.targetMessName,
                            lang
                          )}
                        </span>
                        {b.sendPush && (
                          <span className="rounded-lg bg-[#FFF7ED] dark:bg-[#F97316]/20 px-2 py-0.5 text-[11px] font-semibold text-[#C2410C] dark:text-[#FDBA74] inline-flex items-center gap-1">
                            <Bell className="w-3 h-3" />
                            Push
                          </span>
                        )}
                      </div>
                      <span className="text-[11px] font-medium text-[#5B6B62] dark:text-[#9BB0A4] tabular-nums">
                        {b.status === 'scheduled'
                          ? formatDhakaDateTime(b.scheduledForMs)
                          : formatDhakaDateTime(b.sentAtMs ?? b.createdAtMs)}
                      </span>
                    </div>

                    <div>
                      <h3 className="text-sm font-extrabold text-[#14201A] dark:text-[#EAF2ED] leading-snug break-words">
                        {b.title}
                      </h3>
                      <p className="text-xs text-[#5B6B62] dark:text-[#9BB0A4] mt-1 line-clamp-3 leading-relaxed break-words">
                        {b.body}
                      </p>
                      <div className="flex flex-wrap items-center gap-3 mt-1.5 text-[11px] text-[#5B6B62] dark:text-[#9BB0A4]">
                        <span>{b.createdByEmail}</span>
                        {b.deepLink && (
                          <span className="font-mono text-[#0B5D3B] dark:text-[#6EE7B7]">
                            {b.deepLink}
                          </span>
                        )}
                        {b.expiresAt && (
                          <span>
                            {bn ? 'মেয়াদ:' : 'Exp:'} {formatDisplayDate(b.expiresAt, lang)}
                          </span>
                        )}
                      </div>
                    </div>

                    {/* Real delivery & read stats */}
                    {b.status !== 'scheduled' && (
                      <div className="grid grid-cols-4 gap-2 rounded-xl bg-[#F7F8F5] dark:bg-[#0D1612] p-2.5 text-center tabular-nums">
                        <div>
                          <div className="text-sm font-extrabold text-[#14201A] dark:text-[#EAF2ED]">
                            {b.targetMessIds.length}
                          </div>
                          <div className="text-[10px] font-semibold text-[#5B6B62] dark:text-[#9BB0A4]">
                            {bn ? 'মেস' : 'Messes'}
                          </div>
                        </div>
                        <div>
                          <div className="text-sm font-extrabold text-[#14201A] dark:text-[#EAF2ED]">
                            {st.deliveredNotifs}
                          </div>
                          <div className="text-[10px] font-semibold text-[#5B6B62] dark:text-[#9BB0A4]">
                            {bn ? 'নোটিফ.' : 'Notifs'}
                          </div>
                        </div>
                        <div>
                          <div className="text-sm font-extrabold text-[#0B5D3B] dark:text-[#6EE7B7]">
                            {st.readNotifs}
                            {st.deliveredNotifs > 0 && (
                              <span className="text-[10px] font-bold ml-1">({readPct}%)</span>
                            )}
                          </div>
                          <div className="text-[10px] font-semibold text-[#5B6B62] dark:text-[#9BB0A4]">
                            {bn ? 'পড়া' : 'Read'}
                          </div>
                        </div>
                        <div>
                          <div className="text-sm font-extrabold text-[#14201A] dark:text-[#EAF2ED] flex items-center justify-center gap-0.5">
                            <Eye className="w-3 h-3 text-[#5B6B62]" />
                            {st.noticeSeenCount}
                          </div>
                          <div className="text-[10px] font-semibold text-[#5B6B62] dark:text-[#9BB0A4]">
                            {bn ? 'সিন' : 'Seen'}
                          </div>
                        </div>
                      </div>
                    )}
                    {b.status !== 'scheduled' && (
                      <p className="text-[10px] text-[#5B6B62] dark:text-[#9BB0A4]">
                        {bn
                          ? 'পড়া (%) = নোটিফিকেশন ওপেন। আলাদা লিংক-ক্লিক কাউন্টার সংরক্ষিত হয় না।'
                          : 'Read (%) = real notification opens. Separate link-click counts are not tracked.'}
                      </p>
                    )}

                    {/* Action Row */}
                    <div className="flex flex-wrap items-center gap-2 pt-1">
                      {b.status === 'scheduled' && (
                        <button
                          type="button"
                          onClick={() => setConfirmDispatchItem(b)}
                          disabled={dispatchingId === b.id || rateLimit.blocked}
                          className="min-h-[40px] sm:min-h-[36px] px-3.5 rounded-xl bg-[#0B5D3B] hover:bg-[#063D27] text-white text-xs font-bold inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer disabled:opacity-60"
                        >
                          {dispatchingId === b.id ? (
                            <Loader2 className="w-3.5 h-3.5 animate-spin" />
                          ) : (
                            <Send className="w-3.5 h-3.5" />
                          )}
                          <span>{bn ? 'এখনই পাঠান' : 'Dispatch Now'}</span>
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => handleDuplicate(b)}
                        className="min-h-[40px] sm:min-h-[36px] px-3 rounded-xl border border-[#DCE4DE] dark:border-[#24382F] text-xs font-bold text-[#14201A] dark:text-[#EAF2ED] hover:bg-[#F7F8F5] dark:hover:bg-[#1E2E26] inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
                      >
                        <Copy className="w-3.5 h-3.5" />
                        <span>{bn ? 'কপি করুন' : 'Duplicate'}</span>
                      </button>
                      {(b.status === 'scheduled' || b.active) && (
                        <button
                          type="button"
                          onClick={() => setCancellingItem(b)}
                          className="min-h-[40px] sm:min-h-[36px] px-3 rounded-xl border border-[#F3C6C6] dark:border-[#7F1D1D] text-xs font-bold text-[#B42318] dark:text-[#FCA5A5] hover:bg-[#FEF2F2] dark:hover:bg-[#3A1616]/40 inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
                        >
                          <XCircle className="w-3.5 h-3.5" />
                          <span>{bn ? 'বাতিল' : 'Cancel'}</span>
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          {/* Cross-link to App Update Banner */}
          <div className="rounded-2xl border border-[#DCE4DE] dark:border-[#24382F] bg-[#F7F8F5] dark:bg-[#0D1612] p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex items-start gap-2.5 min-w-0">
              <ArrowUpCircle className="w-5 h-5 text-[#0B5D3B] dark:text-[#6EE7B7] shrink-0 mt-0.5" />
              <div className="text-xs text-[#5B6B62] dark:text-[#9BB0A4] leading-relaxed">
                {bn
                  ? 'নতুন অ্যাপ ভার্সন আপডেট বা বাধ্যতামূলক রিলিজ ব্যানার পাঠাতে অ্যাপ আপডেট ট্যাব ব্যবহার করুন।'
                  : 'For new app version releases or force-update banners, use the App Update tab.'}
              </div>
            </div>
            <Link
              to="/admin/app-update"
              className="min-h-[40px] px-3.5 rounded-xl border border-[#DCE4DE] dark:border-[#24382F] bg-white dark:bg-[#13201A] text-xs font-bold text-[#0B5D3B] dark:text-[#6EE7B7] inline-flex items-center justify-center whitespace-nowrap"
            >
              {bn ? 'অ্যাপ আপডেট' : 'App Update'}
            </Link>
          </div>
        </div>
      </div>

      {/* Cancel Confirmation Modal */}
      {cancellingItem && (
        <div className="fixed inset-0 z-50 bg-black/45 flex items-center justify-center p-4">
          <div className="w-full max-w-md rounded-2xl border border-[#DCE4DE] dark:border-[#24382F] bg-white dark:bg-[#13201A] p-5 space-y-4 shadow-xl">
            <h3 className="text-base font-extrabold text-[#14201A] dark:text-[#EAF2ED]">
              {cancellingItem.status === 'scheduled'
                ? bn
                  ? 'নির্ধারিত ঘোষণা বাতিল করবেন?'
                  : 'Cancel scheduled broadcast?'
                : bn
                  ? 'সক্রিয় ঘোষণা বাতিল করবেন?'
                  : 'Cancel active broadcast?'}
            </h3>
            <p className="text-sm text-[#5B6B62] dark:text-[#9BB0A4] leading-relaxed">
              {cancellingItem.status === 'scheduled'
                ? bn
                  ? `"${cancellingItem.title}" পেন্ডিং তালিকা থেকে বাতিল হয়ে যাবে।`
                  : `"${cancellingItem.title}" will be removed from the pending schedule.`
                : bn
                  ? `"${cancellingItem.title}" মেসের নোটিশ বোর্ড থেকে লুকিয়ে ফেলা হবে।`
                  : `"${cancellingItem.title}" will be marked hidden on target mess notice boards.`}
            </p>
            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setCancellingItem(null)}
                disabled={cancelling}
                className="min-h-[42px] px-4 rounded-xl border border-[#DCE4DE] dark:border-[#24382F] text-sm font-bold text-[#14201A] dark:text-[#EAF2ED] cursor-pointer"
              >
                {bn ? 'ফিরে যান' : 'Keep'}
              </button>
              <button
                type="button"
                onClick={() => void handleConfirmCancel()}
                disabled={cancelling}
                className="min-h-[42px] px-4 rounded-xl bg-[#B42318] text-white text-sm font-bold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
              >
                {cancelling && <Loader2 className="w-4 h-4 animate-spin" />}
                <span>{bn ? 'বাতিল নিশ্চিত করুন' : 'Confirm Cancel'}</span>
              </button>
            </div>
          </div>
        </div>
      )}
      {/* Confirm Immediate Send Modal (prevents accidental sends) */}
      {confirmSendOpen && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4"
        >
          <div className="w-full max-w-md rounded-2xl border border-[#DCE4DE] dark:border-[#24382F] bg-white dark:bg-[#13201A] p-5 space-y-4 shadow-xl">
            <h3 className="text-base font-extrabold text-[#14201A] dark:text-[#EAF2ED] flex items-center gap-2">
              <Send className="w-4 h-4 text-[#0B5D3B] dark:text-[#6EE7B7]" />
              <span>{bn ? 'ঘোষণা পাঠানো নিশ্চিত করুন' : 'Confirm Broadcast Send'}</span>
            </h3>
            <div className="rounded-xl bg-[#F4F9F5] dark:bg-[#0D1C15] border border-[#CFE3D6] dark:border-[#244434] p-3.5 space-y-2 text-xs">
              <div className="font-bold text-[#063D27] dark:text-[#6EE7B7]">
                {formatBroadcastSegmentLabel(segment, segmentArea, selectedMessObj?.name, lang)}
              </div>
              <div className="grid grid-cols-3 gap-2 text-center tabular-nums">
                <div className="rounded-lg bg-white dark:bg-[#13201A] py-1.5">
                  <div className="text-sm font-extrabold">{liveAudience.messes.length}</div>
                  <div className="text-[10px] text-[#5B6B62]">{bn ? 'মেস' : 'Messes'}</div>
                </div>
                <div className="rounded-lg bg-white dark:bg-[#13201A] py-1.5">
                  <div className="text-sm font-extrabold text-[#0B5D3B] dark:text-[#6EE7B7]">
                    {liveAudience.targetUids.length}
                  </div>
                  <div className="text-[10px] text-[#5B6B62]">{bn ? 'ব্যবহারকারী' : 'Users'}</div>
                </div>
                <div className="rounded-lg bg-white dark:bg-[#13201A] py-1.5">
                  <div className="text-sm font-extrabold text-[#C2410C] dark:text-[#FDBA74]">
                    {sendPush ? liveAudience.pushEligibleCount : 0}
                  </div>
                  <div className="text-[10px] text-[#5B6B62]">{bn ? 'পুশ' : 'Push'}</div>
                </div>
              </div>
              <div className="pt-1 border-t border-[#CFE3D6]/70 dark:border-[#244434]">
                <div className="font-bold text-[#14201A] dark:text-[#EAF2ED] break-words">
                  {title.trim()}
                </div>
                <p className="text-[#5B6B62] dark:text-[#9BB0A4] line-clamp-2 mt-0.5 break-words">
                  {body.trim()}
                </p>
              </div>
            </div>
            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setConfirmSendOpen(false)}
                className="min-h-[42px] px-4 rounded-xl border border-[#DCE4DE] dark:border-[#24382F] text-sm font-bold text-[#14201A] dark:text-[#EAF2ED] cursor-pointer"
              >
                {bn ? 'ফিরে যান' : 'Cancel'}
              </button>
              <button
                type="button"
                onClick={() => void executeBroadcastSubmit()}
                className="min-h-[42px] px-4 rounded-xl bg-[#0B5D3B] hover:bg-[#063D27] text-white text-sm font-bold inline-flex items-center gap-1.5 cursor-pointer"
              >
                <Send className="w-4 h-4" />
                <span>
                  {bn
                    ? `হ্যাঁ, ${liveAudience.targetUids.length} জনকে পাঠান`
                    : `Send to ${liveAudience.targetUids.length} users`}
                </span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Confirm Scheduled Dispatch Modal */}
      {confirmDispatchItem && dispatchAudiencePreview && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4"
        >
          <div className="w-full max-w-md rounded-2xl border border-[#DCE4DE] dark:border-[#24382F] bg-white dark:bg-[#13201A] p-5 space-y-4 shadow-xl">
            <h3 className="text-base font-extrabold text-[#14201A] dark:text-[#EAF2ED]">
              {bn ? 'নির্ধারিত ঘোষণা এখন পাঠাবেন?' : 'Dispatch scheduled broadcast now?'}
            </h3>
            <div className="rounded-xl bg-[#F4F9F5] dark:bg-[#0D1C15] border border-[#CFE3D6] dark:border-[#244434] p-3.5 space-y-1.5 text-xs">
              <div className="font-bold text-[#14201A] dark:text-[#EAF2ED] break-words">
                {confirmDispatchItem.title}
              </div>
              <div className="text-[#0B5D3B] dark:text-[#6EE7B7] font-bold tabular-nums">
                {bn
                  ? `${dispatchAudiencePreview.messes.length}টি মেস • ${dispatchAudiencePreview.targetUids.length} জন ব্যবহারকারী`
                  : `${dispatchAudiencePreview.messes.length} messes • ${dispatchAudiencePreview.targetUids.length} users`}
              </div>
            </div>
            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setConfirmDispatchItem(null)}
                className="min-h-[42px] px-4 rounded-xl border border-[#DCE4DE] dark:border-[#24382F] text-sm font-bold cursor-pointer"
              >
                {bn ? 'ফিরে যান' : 'Cancel'}
              </button>
              <button
                type="button"
                onClick={() => void handleDispatchScheduled(confirmDispatchItem)}
                className="min-h-[42px] px-4 rounded-xl bg-[#0B5D3B] hover:bg-[#063D27] text-white text-sm font-bold inline-flex items-center gap-1.5 cursor-pointer"
              >
                <Send className="w-4 h-4" />
                <span>
                  {bn
                    ? `এখনই পাঠান (${dispatchAudiencePreview.targetUids.length})`
                    : `Dispatch (${dispatchAudiencePreview.targetUids.length})`}
                </span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
