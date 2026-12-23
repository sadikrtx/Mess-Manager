import { getTodayDhakaYMD, timestampToDhakaYMD } from './dateUtils';
import type { ToLetReport, ToLetReportTargetType } from './toLetEngine';

export type ModerationPriority = 'critical' | 'high' | 'medium' | 'low';
export type ModerationSlaState = 'ok' | 'warn' | 'breach' | 'resolved';

export type ModerationAppealTargetType =
  | 'tolet_post'
  | 'feed_post'
  | 'feed_comment'
  | 'feed_ban'
  | 'account';

export type ModerationAppealStatus = 'pending' | 'accepted' | 'rejected';

export interface ModerationAppeal {
  id: string;
  userId: string;
  userName: string;
  targetType: ModerationAppealTargetType;
  targetId: string;
  targetLabel: string;
  originalReason: string;
  message: string;
  status: ModerationAppealStatus;
  adminNote: string | null;
  reviewedByEmail: string | null;
  reviewedAtMs: number;
  createdAtMs: number;
  updatedAtMs: number;
}

export interface ModerationKeywordsConfig {
  keywords: string[];
  updatedByEmail: string | null;
  updatedAtMs: number;
}

export interface ModerationStats {
  openCount: number;
  pendingAppealsCount: number;
  resolvedToday: number;
  resolvedWeek: number;
  avgResolveMinutes: number | null;
  slaBreachedCount: number;
  autoFlaggedOpenCount: number;
  repeatOffenderCount: number;
}

export const SLA_WARN_MS = 12 * 60 * 60 * 1000;
export const SLA_BREACH_MS = 24 * 60 * 60 * 1000;

/**
 * Optional starter suggestions that an admin can explicitly load (never auto-seeded).
 */
export const SUGGESTED_MODERATION_KEYWORDS: readonly string[] = [
  'scam',
  'fraud',
  'fake',
  'advance first',
  'bkash advance',
  'নকল',
  'প্রতারণা',
  'ভুয়া',
  'দালাল',
  'অগ্রিম টাকা',
  'স্প্যাম',
  'গালাগাল',
];

export function formatReportTargetTypeLabel(
  targetType: ToLetReportTargetType,
  lang: 'bn' | 'en' = 'bn'
): string {
  const bn = lang !== 'en';
  switch (targetType) {
    case 'post':
      return bn ? 'সিট পোস্ট' : 'Seat Post';
    case 'looking':
      return bn ? 'সিট খুঁজছেন' : 'Feed (Seeking)';
    case 'tips':
      return bn ? 'মেস টিপস' : 'Feed (Tips)';
    case 'comment':
      return bn ? 'মন্তব্য' : 'Comment';
    case 'enquiry':
      return bn ? 'এনকোয়ারি' : 'Enquiry';
    case 'user':
      return bn ? 'ব্যবহারকারী' : 'User';
    case 'mess':
      return bn ? 'মেস' : 'Mess';
  }
}

export function formatAppealTargetTypeLabel(
  targetType: ModerationAppealTargetType,
  lang: 'bn' | 'en' = 'bn'
): string {
  const bn = lang !== 'en';
  switch (targetType) {
    case 'tolet_post':
      return bn ? 'সিট পোস্ট' : 'Seat Post';
    case 'feed_post':
      return bn ? 'ফিড পোস্ট' : 'Feed Post';
    case 'feed_comment':
      return bn ? 'ফিড মন্তব্য' : 'Feed Comment';
    case 'feed_ban':
      return bn ? 'ফিড নিষেধাজ্ঞা' : 'Feed Ban';
    case 'account':
      return bn ? 'অ্যাকাউন্ট' : 'Account';
  }
}

export function normalizeModerationKeywords(raw: readonly string[]): string[] {
  const seen = new Set<string>();
  const result: string[] = [];
  for (const item of raw) {
    const clean = item.trim().toLowerCase().slice(0, 60);
    if (clean.length < 2 || seen.has(clean)) continue;
    seen.add(clean);
    result.push(clean);
    if (result.length >= 100) break;
  }
  return result;
}

/**
 * Checks text against admin-configured auto-flag keywords (Bangla + English).
 * STRICTLY flags only — never deletes or blocks user content.
 */
export function matchModerationKeywords(
  text: string,
  keywords: readonly string[]
): string[] {
  const haystack = text.trim().toLowerCase();
  if (!haystack || keywords.length === 0) return [];
  const hits: string[] = [];
  for (const kw of keywords) {
    const clean = kw.trim().toLowerCase();
    if (clean.length < 2) continue;
    if (haystack.includes(clean)) {
      hits.push(clean);
      if (hits.length >= 10) break;
    }
  }
  return hits;
}

export function computeReportAgeAndSla(
  createdAtMs: number,
  status: ToLetReport['status'],
  nowMs: number = Date.now()
): {
  ageMinutes: number;
  ageLabelBn: string;
  ageLabelEn: string;
  slaState: ModerationSlaState;
} {
  if (!createdAtMs || !Number.isFinite(createdAtMs)) {
    return {
      ageMinutes: 0,
      ageLabelBn: '—',
      ageLabelEn: '—',
      slaState: status === 'open' ? 'ok' : 'resolved',
    };
  }
  const diffMs = Math.max(0, nowMs - createdAtMs);
  const ageMinutes = Math.floor(diffMs / 60_000);
  let ageLabelBn: string;
  let ageLabelEn: string;
  if (ageMinutes < 1) {
    ageLabelBn = 'এইমাত্র';
    ageLabelEn = 'Just now';
  } else if (ageMinutes < 60) {
    ageLabelBn = `${ageMinutes}মি`;
    ageLabelEn = `${ageMinutes}m`;
  } else if (ageMinutes < 60 * 24) {
    const hrs = Math.floor(ageMinutes / 60);
    ageLabelBn = `${hrs}ঘ`;
    ageLabelEn = `${hrs}h`;
  } else {
    const days = Math.floor(ageMinutes / (60 * 24));
    ageLabelBn = `${days}দিন`;
    ageLabelEn = `${days}d`;
  }

  let slaState: ModerationSlaState;
  if (status !== 'open') {
    slaState = 'resolved';
  } else if (diffMs >= SLA_BREACH_MS) {
    slaState = 'breach';
  } else if (diffMs >= SLA_WARN_MS) {
    slaState = 'warn';
  } else {
    slaState = 'ok';
  }
  return { ageMinutes, ageLabelBn, ageLabelEn, slaState };
}

export function computeReportPriority(
  report: ToLetReport,
  repeatCount: number,
  nowMs: number = Date.now()
): ModerationPriority {
  const { slaState } = computeReportAgeAndSla(
    report.createdAtMs,
    report.status,
    nowMs
  );
  if (repeatCount >= 3 || (report.status === 'open' && slaState === 'breach' && (report.targetType === 'user' || report.targetType === 'mess'))) {
    return 'critical';
  }
  if (
    repeatCount >= 2 ||
    report.targetType === 'user' ||
    report.targetType === 'mess' ||
    (report.status === 'open' && slaState === 'breach')
  ) {
    return 'high';
  }
  if (
    report.autoFlagged ||
    report.targetType === 'post' ||
    (report.status === 'open' && slaState === 'warn')
  ) {
    return 'medium';
  }
  return 'low';
}

export function formatDurationShort(
  minutes: number | null,
  lang: 'bn' | 'en' = 'bn'
): string {
  if (minutes === null || !Number.isFinite(minutes)) return '—';
  const m = Math.max(0, Math.round(minutes));
  if (m < 60) return lang === 'en' ? `${m}m` : `${m} মি.`;
  const hrs = Math.floor(m / 60);
  const rem = m % 60;
  if (hrs < 24) {
    return lang === 'en'
      ? rem > 0 ? `${hrs}h ${rem}m` : `${hrs}h`
      : rem > 0 ? `${hrs} ঘ. ${rem} মি.` : `${hrs} ঘ.`;
  }
  const days = Math.floor(hrs / 24);
  const remH = hrs % 24;
  return lang === 'en'
    ? remH > 0 ? `${days}d ${remH}h` : `${days}d`
    : remH > 0 ? `${days} দিন ${remH} ঘ.` : `${days} দিন`;
}

export function computeModerationStats(
  reports: readonly ToLetReport[],
  appeals: readonly ModerationAppeal[],
  nowMs: number = Date.now()
): ModerationStats {
  const todayYMD = getTodayDhakaYMD(new Date(nowMs));
  const weekAgoMs = nowMs - 7 * 24 * 60 * 60 * 1000;

  let openCount = 0;
  let resolvedToday = 0;
  let resolvedWeek = 0;
  let resolveSumMin = 0;
  let resolveSamples = 0;
  let slaBreachedCount = 0;
  let autoFlaggedOpenCount = 0;
  const countsByTarget: Record<string, number> = {};

  for (const rep of reports) {
    if (rep.targetId) {
      countsByTarget[rep.targetId] = (countsByTarget[rep.targetId] ?? 0) + 1;
    }
    if (rep.status === 'open') {
      openCount += 1;
      if (rep.autoFlagged) autoFlaggedOpenCount += 1;
      const { slaState } = computeReportAgeAndSla(rep.createdAtMs, rep.status, nowMs);
      if (slaState === 'breach') slaBreachedCount += 1;
    } else {
      const doneMs = rep.resolvedAtMs || rep.reviewedAtMs || 0;
      if (doneMs > 0) {
        if (timestampToDhakaYMD(new Date(doneMs)) === todayYMD) {
          resolvedToday += 1;
        }
        if (doneMs >= weekAgoMs && doneMs <= nowMs + 60_000) {
          resolvedWeek += 1;
        }
        if (rep.createdAtMs > 0 && doneMs >= rep.createdAtMs) {
          resolveSumMin += (doneMs - rep.createdAtMs) / 60_000;
          resolveSamples += 1;
        }
      }
    }
  }

  let repeatOffenderCount = 0;
  for (const cnt of Object.values(countsByTarget)) {
    if (cnt >= 2) repeatOffenderCount += 1;
  }

  const pendingAppealsCount = appeals.filter((a) => a.status === 'pending').length;

  return {
    openCount,
    pendingAppealsCount,
    resolvedToday,
    resolvedWeek,
    avgResolveMinutes:
      resolveSamples > 0 ? Math.round(resolveSumMin / resolveSamples) : null,
    slaBreachedCount,
    autoFlaggedOpenCount,
    repeatOffenderCount,
  };
}

export const QUICK_REPORT_REASONS: ReadonlyArray<{
  id: string;
  bn: string;
  en: string;
}> = [
  { id: 'fake_scam', bn: 'ভুয়া তথ্য বা প্রতারণা', en: 'Fake info or scam' },
  { id: 'spam', bn: 'স্প্যাম / বারবার একই পোস্ট', en: 'Spam or duplicate' },
  { id: 'harassment', bn: 'অশালীন ভাষা বা হয়রানি', en: 'Abusive language / harassment' },
  { id: 'wrong_price', bn: 'ভুল ভাড়া / লুকানো শর্ত', en: 'Misleading rent / hidden terms' },
  { id: 'impersonation', bn: 'ভুয়া পরিচয় / অন্যের মেস', en: 'Impersonation / wrong mess' },
];
