import type { PerformanceBadgeKey } from './performanceReportEngine';

export type ProfileCoverTheme = 'emerald' | 'ocean' | 'sunset' | 'slate';

export interface MemberPrivacyPrefs {
  showBio: boolean;
  showArea: boolean;
  showMetrics: boolean;
  showHistory: boolean;
}

export interface MemberProfileCustomization {
  bio: string;
  area: string;
  coverTheme: ProfileCoverTheme;
  privacy: MemberPrivacyPrefs;
}

export const DEFAULT_MEMBER_PRIVACY: MemberPrivacyPrefs = {
  showBio: true,
  showArea: true,
  showMetrics: true,
  showHistory: true,
};

export const DEFAULT_MEMBER_PROFILE_CUSTOM: MemberProfileCustomization = {
  bio: '',
  area: '',
  coverTheme: 'emerald',
  privacy: DEFAULT_MEMBER_PRIVACY,
};

export const PROFILE_COVER_GRADIENTS: Record<
  ProfileCoverTheme,
  { className: string; labelBn: string; labelEn: string }
> = {
  emerald: {
    className: 'from-[#0B5D3B] via-[#094D31] to-[#053320]',
    labelBn: 'সবুজ',
    labelEn: 'Emerald',
  },
  ocean: {
    className: 'from-[#0F4C5C] via-[#125E75] to-[#083344]',
    labelBn: 'সমুদ্র',
    labelEn: 'Ocean',
  },
  sunset: {
    className: 'from-[#9A3412] via-[#B45309] to-[#7C2D12]',
    labelBn: 'সন্ধ্যা',
    labelEn: 'Sunset',
  },
  slate: {
    className: 'from-[#1E293B] via-[#334155] to-[#0F172A]',
    labelBn: 'স্লেট',
    labelEn: 'Slate',
  },
};

function customKey(uid: string): string {
  return `mf_profile_custom_${uid}`;
}

export function loadMemberProfileCustom(uid: string | null | undefined): MemberProfileCustomization {
  if (!uid) return DEFAULT_MEMBER_PROFILE_CUSTOM;
  try {
    const raw = localStorage.getItem(customKey(uid));
    if (!raw) return DEFAULT_MEMBER_PROFILE_CUSTOM;
    const parsed = JSON.parse(raw) as Partial<MemberProfileCustomization>;
    const coverTheme: ProfileCoverTheme =
      parsed.coverTheme === 'ocean' ||
      parsed.coverTheme === 'sunset' ||
      parsed.coverTheme === 'slate'
        ? parsed.coverTheme
        : 'emerald';
    const p = parsed.privacy;
    return {
      bio: typeof parsed.bio === 'string' ? parsed.bio.slice(0, 180) : '',
      area: typeof parsed.area === 'string' ? parsed.area.slice(0, 60) : '',
      coverTheme,
      privacy: {
        showBio: p?.showBio !== false,
        showArea: p?.showArea !== false,
        showMetrics: p?.showMetrics !== false,
        showHistory: p?.showHistory !== false,
      },
    };
  } catch {
    return DEFAULT_MEMBER_PROFILE_CUSTOM;
  }
}

export function saveMemberProfileCustom(
  uid: string,
  next: MemberProfileCustomization
): void {
  if (!uid) return;
  try {
    localStorage.setItem(
      customKey(uid),
      JSON.stringify({
        bio: next.bio.trim().slice(0, 180),
        area: next.area.trim().slice(0, 60),
        coverTheme: next.coverTheme,
        privacy: {
          showBio: next.privacy.showBio !== false,
          showArea: next.privacy.showArea !== false,
          showMetrics: next.privacy.showMetrics !== false,
          showHistory: next.privacy.showHistory !== false,
        },
      })
    );
  } catch {
    // Ignore storage quota or private mode failures
  }
}

export function computeCompositeTrustScore(params: {
  isNewUser: boolean;
  badgeKey: PerformanceBadgeKey;
  depositOnTimePct?: number | null;
  dutyReliabilityPct?: number | null;
  bazarEntriesCount?: number;
  monthsStayed?: number;
  managerReferenceCount?: number;
  verified?: boolean;
}): number | null {
  if (params.isNewUser) return null;

  let weighted = 0;
  let totalWeight = 0;

  // Payment punctuality (35%)
  if (typeof params.depositOnTimePct === 'number' && Number.isFinite(params.depositOnTimePct)) {
    weighted += Math.max(0, Math.min(100, params.depositOnTimePct)) * 0.35;
    totalWeight += 0.35;
  }

  // Duty reliability (25%)
  if (typeof params.dutyReliabilityPct === 'number' && Number.isFinite(params.dutyReliabilityPct)) {
    weighted += Math.max(0, Math.min(100, params.dutyReliabilityPct)) * 0.25;
    totalWeight += 0.25;
  }

  // Bazar participation (15%)
  const bazar = typeof params.bazarEntriesCount === 'number' ? Math.max(0, params.bazarEntriesCount) : 0;
  if (bazar > 0) {
    weighted += Math.min(100, 45 + bazar * 9) * 0.15;
    totalWeight += 0.15;
  }

  // Tenure stability (15%)
  const months = typeof params.monthsStayed === 'number' ? Math.max(0, params.monthsStayed) : 0;
  if (months > 0) {
    weighted += Math.min(100, 40 + months * 10) * 0.15;
    totalWeight += 0.15;
  }

  // Manager refs & badge base (10%)
  const refs = typeof params.managerReferenceCount === 'number' ? Math.max(0, params.managerReferenceCount) : 0;
  let base = 50;
  if (params.badgeKey === 'trusted_member') base = 90;
  else if (params.badgeKey === 'verified_history') base = 82;
  else if (params.badgeKey === 'active_member') base = 70;
  else if (params.badgeKey === 'record_available') base = 62;
  if (params.verified) base = Math.min(100, base + 6);
  base = Math.min(100, base + Math.min(8, refs * 3));

  if (totalWeight === 0) return base;

  weighted += base * 0.1;
  totalWeight += 0.1;
  return Math.max(0, Math.min(100, Math.round(weighted / totalWeight)));
}

export function buildMessProfileShareUrl(messId: string): string {
  const origin = typeof window !== 'undefined' ? window.location.origin : '';
  return `${origin}/app/feed?mess=${encodeURIComponent(messId)}`;
}

export function buildMemberProfileShareUrl(uid: string): string {
  const origin = typeof window !== 'undefined' ? window.location.origin : '';
  return `${origin}/app/feed?member=${encodeURIComponent(uid)}`;
}

export async function copyTextSafely(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard && window.isSecureContext) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // Fallback below
  }
  try {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.focus();
    ta.select();
    const ok = document.execCommand('copy');
    document.body.removeChild(ta);
    return ok;
  } catch {
    return false;
  }
}
