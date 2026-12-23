/**
 * Prompt 78: Clean URL Routing helpers.
 *
 * - Normal navigation never appends `?mess=<id>`. Mess context comes from session
 *   (MessContext: activeMessId / lastMessId / localStorage).
 * - Old links carrying `?mess=<id>` or legacy aliases (/app/comparison, /app/settle-up,
 *   /app/home, /app/meals, /admin/dashboard) resolve and redirect cleanly.
 * - Member detail links use short human-readable slugs (/app/members/<slug>) instead
 *   of raw Firebase UIDs.
 */

export const LEGACY_ROUTE_REDIRECTS: Record<string, string> = {
  '/app/home': '/app',
  '/app/meals': '/app/meal',
  '/app/comparison': '/app/compare',
  '/app/settle-up': '/app/settle',
  '/admin/dashboard': '/admin',
};

/**
 * Strips the `mess` query parameter from an internal URL string while preserving
 * pathname, hash, and any other intentional query parameters (e.g. `month`, `post`, `tab`).
 */
export function stripMessParam(rawUrl: string): string {
  if (!rawUrl || !rawUrl.includes('mess=')) return rawUrl;
  const hashIdx = rawUrl.indexOf('#');
  const hash = hashIdx >= 0 ? rawUrl.slice(hashIdx) : '';
  const withoutHash = hashIdx >= 0 ? rawUrl.slice(0, hashIdx) : rawUrl;
  const qIdx = withoutHash.indexOf('?');
  if (qIdx < 0) return rawUrl;
  const pathname = withoutHash.slice(0, qIdx);
  const params = new URLSearchParams(withoutHash.slice(qIdx + 1));
  params.delete('mess');
  const nextSearch = params.toString();
  return `${pathname}${nextSearch ? `?${nextSearch}` : ''}${hash}`;
}

/**
 * Normalizes legacy route aliases and removes `?mess=` from an internal path.
 */
export function normalizeInternalPath(rawUrl: string): string {
  const stripped = stripMessParam(rawUrl);
  const qIdx = stripped.indexOf('?');
  const hIdx = stripped.indexOf('#');
  const cut =
    qIdx >= 0 && hIdx >= 0
      ? Math.min(qIdx, hIdx)
      : qIdx >= 0
        ? qIdx
        : hIdx >= 0
          ? hIdx
          : stripped.length;
  const pathname = stripped.slice(0, cut);
  const tail = stripped.slice(cut);
  const mapped = LEGACY_ROUTE_REDIRECTS[pathname] ?? pathname;
  return `${mapped}${tail}`;
}

/**
 * Compact Bengali -> Latin transliteration map for clean ASCII member URL slugs.
 */
const BN_TO_LATIN: Record<string, string> = {
  'অ': 'o', 'আ': 'a', 'ই': 'i', 'ঈ': 'i', 'উ': 'u', 'ঊ': 'u', 'ঋ': 'ri',
  'এ': 'e', 'ঐ': 'oi', 'ও': 'o', 'ঔ': 'ou',
  'ক': 'k', 'খ': 'kh', 'গ': 'g', 'ঘ': 'gh', 'ঙ': 'ng',
  'চ': 'ch', 'ছ': 'chh', 'জ': 'j', 'ঝ': 'jh', 'ঞ': 'n',
  'ট': 't', 'ঠ': 'th', 'ড': 'd', 'ঢ': 'dh', 'ণ': 'n',
  'ত': 't', 'থ': 'th', 'দ': 'd', 'ধ': 'dh', 'ন': 'n',
  'প': 'p', 'ফ': 'f', 'ব': 'b', 'ভ': 'bh', 'ম': 'm',
  'য': 'j', 'র': 'r', 'ল': 'l', 'শ': 'sh', 'ষ': 'sh', 'স': 's', 'হ': 'h',
  'ড়': 'r', 'ঢ়': 'rh', 'য়': 'y', 'ড়': 'r', 'ঢ়': 'rh', 'য়': 'y',
  'ৎ': 't', 'ং': 'ng', 'ঃ': 'h', 'ঁ': '',
  'া': 'a', 'ি': 'i', 'ী': 'i', 'ু': 'u', 'ূ': 'u', 'ৃ': 'ri',
  'ে': 'e', 'ৈ': 'oi', 'ো': 'o', 'ৌ': 'ou', '্': '',
  '০': '0', '১': '1', '২': '2', '৩': '3', '৪': '4',
  '৫': '5', '৬': '6', '৭': '7', '৮': '8', '৯': '9',
};

function transliterateToAscii(input: string): string {
  let out = '';
  for (let i = 0; i < input.length; i += 1) {
    const ch = input[i];
    const two = input.slice(i, i + 2);
    if (BN_TO_LATIN[two] !== undefined) {
      out += BN_TO_LATIN[two];
      i += 1;
      continue;
    }
    if (BN_TO_LATIN[ch] !== undefined) {
      out += BN_TO_LATIN[ch];
      continue;
    }
    out += ch;
  }
  return out;
}

function shortStableHash(id: string): string {
  let h = 2166136261;
  for (let i = 0; i < id.length; i += 1) {
    h ^= id.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0).toString(36).slice(0, 4);
}

export interface SlugMemberLike {
  id: string;
  name?: string | null;
}

/**
 * Generates a short base slug from a member's name (e.g. "Rahim Uddin" -> "rahim-uddin").
 */
export function buildBaseMemberSlug(name?: string | null, fallbackId?: string): string {
  const raw = (name ?? '').trim();
  const ascii = transliterateToAscii(raw)
    .toLowerCase()
    .replace(/[^a-z0-9\s-]/g, '')
    .replace(/[\s_-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 24)
    .replace(/-+$/g, '');

  if (ascii && ascii !== 'add') {
    return ascii;
  }
  return `m-${shortStableHash(fallbackId || raw || 'member')}`;
}

/**
 * Builds a deterministic short slug map for all members in a mess so collisions
 * resolve cleanly to `rahim`, `rahim-2`, `rahim-3` without exposing raw UIDs.
 */
export function buildMemberSlugMap(
  members: ReadonlyArray<SlugMemberLike>
): Map<string, string> {
  const byId = new Map<string, string>();
  const used = new Map<string, number>();

  // Deterministic order by member id
  const sorted = [...members].sort((a, b) => a.id.localeCompare(b.id));
  for (const m of sorted) {
    const base = buildBaseMemberSlug(m.name, m.id);
    const count = (used.get(base) ?? 0) + 1;
    used.set(base, count);
    const finalSlug = count === 1 ? base : `${base}-${count}`;
    byId.set(m.id, finalSlug);
  }
  return byId;
}

/**
 * Returns the clean URL slug for a single member inside the current mess list.
 */
export function getMemberSlug(
  member: SlugMemberLike | null | undefined,
  members: ReadonlyArray<SlugMemberLike>
): string {
  if (!member) return '';
  const map = buildMemberSlugMap(members);
  return map.get(member.id) ?? buildBaseMemberSlug(member.name, member.id);
}

/**
 * Builds the clean route path to a member detail page (no raw UID, no ?mess=).
 */
export function getMemberDetailPath(
  memberOrId: SlugMemberLike | string | null | undefined,
  members: ReadonlyArray<SlugMemberLike>
): string {
  if (!memberOrId) return '/app/members';
  if (typeof memberOrId === 'string') {
    const matched = members.find((m) => m.id === memberOrId);
    if (!matched) return `/app/members/${encodeURIComponent(memberOrId)}`;
    return `/app/members/${getMemberSlug(matched, members)}`;
  }
  return `/app/members/${getMemberSlug(memberOrId, members)}`;
}

/**
 * Resolves a route param that may be either a clean short slug OR a legacy raw memberId.
 */
export function resolveMemberBySlugOrId<T extends SlugMemberLike>(
  slugOrId: string | undefined | null,
  members: ReadonlyArray<T>
): T | null {
  if (!slugOrId) return null;
  const decoded = decodeURIComponent(slugOrId).trim();
  if (!decoded) return null;

  // 1. Exact slug match (case-insensitive)
  const lower = decoded.toLowerCase();
  const slugMap = buildMemberSlugMap(members);
  for (const m of members) {
    if (slugMap.get(m.id)?.toLowerCase() === lower) {
      return m;
    }
  }

  // 2. Backwards-compatible raw ID match (old bookmarks / notifications)
  const byId = members.find((m) => m.id === decoded);
  return byId ?? null;
}
