import {
  normalizeAdminEmail,
  PLATFORM_ADMIN_ROLES,
  type PlatformAdminRole,
  type PlatformStaffRole,
} from './adminConfig';

// ============================================================================
// Role × Feature Permission Matrix
// ============================================================================

export type AdminPermissionFeature =
  | 'dashboard'
  | 'analytics'
  | 'growth'
  | 'promos'
  | 'messes'
  | 'users'
  | 'moderation'
  | 'broadcasts'
  | 'app_update'
  | 'staff'
  | 'system'
  | 'danger_actions'
  | 'settings_edit';

export interface AdminFeatureMeta {
  id: AdminPermissionFeature;
  labelBn: string;
  labelEn: string;
  descBn: string;
  descEn: string;
  category: 'tab' | 'action';
}

export const ADMIN_PERMISSION_FEATURES: readonly AdminFeatureMeta[] = [
  {
    id: 'dashboard',
    labelBn: 'ড্যাশবোর্ড',
    labelEn: 'Dashboard',
    descBn: 'মূল পরিসংখ্যান ও সামারি',
    descEn: 'Core overview & KPIs',
    category: 'tab',
  },
  {
    id: 'analytics',
    labelBn: 'অ্যানালিটিক্স',
    labelEn: 'Analytics',
    descBn: 'গ্রোথ, রিটেনশন ও চার্ট',
    descEn: 'Growth, retention & charts',
    category: 'tab',
  },
  {
    id: 'growth',
    labelBn: 'গ্রোথ ও SEO',
    labelEn: 'Growth & SEO',
    descBn: 'SEO, রেফারেল ও এলাকা পেজ',
    descEn: 'SEO, referrals & area pages',
    category: 'tab',
  },
  {
    id: 'promos',
    labelBn: 'ক্রস-প্রোমো',
    labelEn: 'Cross-Promo',
    descBn: 'নিজস্ব পণ্য প্রোমো ও ক্লিক পরিসংখ্যান',
    descEn: 'Own product promos & click stats',
    category: 'tab',
  },
  {
    id: 'messes',
    labelBn: 'মেসসমূহ',
    labelEn: 'Messes',
    descBn: 'মেস তালিকা ও পরিচালনা',
    descEn: 'Mess list & management',
    category: 'tab',
  },
  {
    id: 'users',
    labelBn: 'ইউজার',
    labelEn: 'Users',
    descBn: 'ইউজার তালিকা ও ৩৬০ প্রোফাইল',
    descEn: 'User list & 360 profile',
    category: 'tab',
  },
  {
    id: 'moderation',
    labelBn: 'মডারেশন',
    labelEn: 'Moderation',
    descBn: 'রিপোর্ট, ফিড, সিট পোস্ট ও আপিল',
    descEn: 'Reports, feed, seat posts & appeals',
    category: 'tab',
  },
  {
    id: 'broadcasts',
    labelBn: 'ঘোষণা',
    labelEn: 'Broadcasts',
    descBn: 'প্ল্যাটফর্ম নোটিশ ও শিডিউল',
    descEn: 'Platform notices & scheduling',
    category: 'tab',
  },
  {
    id: 'app_update',
    labelBn: 'অ্যাপ আপডেট',
    labelEn: 'App Update',
    descBn: 'ভার্সন নীতি ও ফোর্স আপডেট',
    descEn: 'Version policy & force update',
    category: 'tab',
  },
  {
    id: 'staff',
    labelBn: 'স্টাফ ও নিরাপত্তা',
    labelEn: 'Staff & Security',
    descBn: 'স্টাফ, অনুমতি ম্যাট্রিক্স ও 2FA নীতি',
    descEn: 'Staff, permission matrix & 2FA policy',
    category: 'tab',
  },
  {
    id: 'system',
    labelBn: 'সিস্টেম হেলথ',
    labelEn: 'System Health',
    descBn: 'ডায়াগনস্টিকস, ফ্ল্যাগ ও ব্যাকআপ',
    descEn: 'Diagnostics, flags & backup',
    category: 'tab',
  },
  {
    id: 'settings_edit',
    labelBn: 'সেটিংস পরিবর্তন',
    labelEn: 'Edit Settings',
    descBn: 'সিস্টেম/SEO/ফ্ল্যাগ পরিবর্তন',
    descEn: 'Modify system, SEO & flags',
    category: 'action',
  },
  {
    id: 'danger_actions',
    labelBn: 'বিপজ্জনক কাজ',
    labelEn: 'Danger Actions',
    descBn: 'মেইনটেন্যান্স, ইমপোর্ট, স্থায়ী ব্যান',
    descEn: 'Maintenance, import & permanent bans',
    category: 'action',
  },
];

export type PermissionMatrix = Record<
  PlatformAdminRole,
  Record<AdminPermissionFeature, boolean>
>;

function makeRow(
  enabled: readonly AdminPermissionFeature[]
): Record<AdminPermissionFeature, boolean> {
  const set = new Set<AdminPermissionFeature>(enabled);
  const row = {} as Record<AdminPermissionFeature, boolean>;
  for (const f of ADMIN_PERMISSION_FEATURES) {
    row[f.id] = set.has(f.id);
  }
  return row;
}

export const DEFAULT_PERMISSION_MATRIX: PermissionMatrix = {
  super_admin: makeRow(ADMIN_PERMISSION_FEATURES.map((f) => f.id)),
  admin: makeRow([
    'dashboard',
    'analytics',
    'growth',
    'promos',
    'messes',
    'users',
    'moderation',
    'broadcasts',
    'app_update',
  ]),
  moderator: makeRow(['dashboard', 'moderation']),
  support: makeRow(['dashboard', 'analytics', 'messes', 'users']),
};

/**
 * Safely hydrates a permission matrix from Firestore, preserving defaults
 * and always keeping Super Admin locked to full access.
 */
export function mergePermissionMatrix(raw: unknown): PermissionMatrix {
  const result: PermissionMatrix = {
    super_admin: { ...DEFAULT_PERMISSION_MATRIX.super_admin },
    admin: { ...DEFAULT_PERMISSION_MATRIX.admin },
    moderator: { ...DEFAULT_PERMISSION_MATRIX.moderator },
    support: { ...DEFAULT_PERMISSION_MATRIX.support },
  };
  if (!raw || typeof raw !== 'object') return result;
  const src = raw as Record<string, unknown>;
  for (const role of PLATFORM_ADMIN_ROLES) {
    if (role === 'super_admin') continue; // Always full access — cannot lock out last Super Admin
    const row = src[role];
    if (!row || typeof row !== 'object') continue;
    const rowObj = row as Record<string, unknown>;
    for (const f of ADMIN_PERMISSION_FEATURES) {
      if (typeof rowObj[f.id] === 'boolean') {
        result[role][f.id] = rowObj[f.id] as boolean;
      } else if (f.id === 'promos' && typeof rowObj.growth === 'boolean') {
        // Backwards compatibility for permission matrices saved before promos row existed
        result[role][f.id] = rowObj.growth as boolean;
      }
    }
  }
  // Security hard floor: only Super Admin can manage staff or edit core settings
  result.admin.staff = false;
  result.moderator.staff = false;
  result.support.staff = false;
  result.support.danger_actions = false;
  result.support.settings_edit = false;
  return result;
}

const TAB_TO_FEATURE: Record<string, AdminPermissionFeature> = {
  dashboard: 'dashboard',
  analytics: 'analytics',
  growth: 'growth',
  referrals: 'growth',
  areas: 'growth',
  promos: 'promos',
  'feed-studio': 'promos',
  messes: 'messes',
  verification: 'growth',
  users: 'users',
  support: 'users',
  'to-let': 'moderation',
  broadcasts: 'broadcasts',
  'app-update': 'app_update',
  staff: 'staff',
  system: 'system',
  audit: 'system',
  backup: 'system',
  'feature-flags': 'system',
  settings: 'system',
};

export function canRoleAccessTab(
  role: PlatformAdminRole,
  tabId: string,
  matrix: PermissionMatrix = DEFAULT_PERMISSION_MATRIX
): boolean {
  if (role === 'super_admin') return true;
  if (tabId === 'staff') return false;
  const feature = TAB_TO_FEATURE[tabId];
  if (!feature) return false;
  return Boolean(matrix[role]?.[feature]);
}

export function canRolePerformFeature(
  role: PlatformAdminRole,
  feature: AdminPermissionFeature,
  matrix: PermissionMatrix = DEFAULT_PERMISSION_MATRIX
): boolean {
  if (role === 'super_admin') return true;
  if (feature === 'staff') return false;
  return Boolean(matrix[role]?.[feature]);
}

// ============================================================================
// Hard Staff Governance Guards
// ============================================================================

export function assertCanModifyStaffRole(params: {
  actorEmail: string;
  targetEmail: string;
  targetCurrentRole: PlatformAdminRole;
  nextRole: PlatformStaffRole;
  activeSuperAdminCount: number;
  lang?: 'bn' | 'en';
}): { allowed: boolean; message?: string } {
  const actor = normalizeAdminEmail(params.actorEmail);
  const target = normalizeAdminEmail(params.targetEmail);
  const bn = params.lang !== 'en';

  if (actor && target && actor === target) {
    return {
      allowed: false,
      message: bn
        ? 'কেউ নিজের রোল পরিবর্তন করতে পারবেন না।'
        : 'Nobody can change their own role.',
    };
  }
  if (
    params.targetCurrentRole === 'super_admin' &&
    params.activeSuperAdminCount <= 1
  ) {
    return {
      allowed: false,
      message: bn
        ? 'শেষ সুপার অ্যাডমিনকে ডিমোট করা যাবে না।'
        : 'The last Super Admin cannot be demoted.',
    };
  }
  return { allowed: true };
}

export function assertCanRemoveOrSuspendStaff(params: {
  actorEmail: string;
  targetEmail: string;
  targetCurrentRole: PlatformAdminRole;
  activeSuperAdminCount: number;
  lang?: 'bn' | 'en';
}): { allowed: boolean; message?: string } {
  const actor = normalizeAdminEmail(params.actorEmail);
  const target = normalizeAdminEmail(params.targetEmail);
  const bn = params.lang !== 'en';

  if (actor && target && actor === target) {
    return {
      allowed: false,
      message: bn
        ? 'কেউ নিজেকে স্টাফ তালিকা থেকে সরাতে বা নিষ্ক্রিয় করতে পারবেন না।'
        : 'Nobody can suspend or remove themselves.',
    };
  }
  if (
    params.targetCurrentRole === 'super_admin' &&
    params.activeSuperAdminCount <= 1
  ) {
    return {
      allowed: false,
      message: bn
        ? 'শেষ সুপার অ্যাডমিনকে সরানো বা নিষ্ক্রিয় করা যাবে না।'
        : 'The last Super Admin cannot be removed or suspended.',
    };
  }
  return { allowed: true };
}

// ============================================================================
// RFC 6238 TOTP (Web Crypto HMAC-SHA1) + One-Time Backup Codes
// ============================================================================

const BASE32_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
const BACKUP_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

export function generateTotpSecretBase32(byteLength: number = 20): string {
  const bytes = new Uint8Array(byteLength);
  if (typeof window !== 'undefined' && window.crypto?.getRandomValues) {
    window.crypto.getRandomValues(bytes);
  } else {
    throw new Error('Secure random generator is unavailable in this browser.');
  }
  let bits = 0;
  let value = 0;
  let output = '';
  for (let i = 0; i < bytes.length; i++) {
    value = (value << 8) | bytes[i];
    bits += 8;
    while (bits >= 5) {
      output += BASE32_ALPHABET[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) {
    output += BASE32_ALPHABET[(value << (5 - bits)) & 31];
  }
  return output;
}

export function decodeBase32(base32: string): Uint8Array {
  const clean = base32.toUpperCase().replace(/[^A-Z2-7]/g, '');
  let bits = 0;
  let value = 0;
  const out: number[] = [];
  for (let i = 0; i < clean.length; i++) {
    const idx = BASE32_ALPHABET.indexOf(clean[i]);
    if (idx === -1) continue;
    value = (value << 5) | idx;
    bits += 5;
    if (bits >= 8) {
      out.push((value >>> (bits - 8)) & 0xff);
      bits -= 8;
    }
  }
  return new Uint8Array(out);
}

export function buildOtpAuthUri(params: {
  secretBase32: string;
  email: string;
  issuer?: string;
}): string {
  const issuer = params.issuer || 'MessFamily Admin';
  const account = normalizeAdminEmail(params.email);
  const label = `${encodeURIComponent(issuer)}:${encodeURIComponent(account)}`;
  const query = new URLSearchParams({
    secret: params.secretBase32,
    issuer,
    algorithm: 'SHA1',
    digits: '6',
    period: '30',
  });
  return `otpauth://totp/${label}?${query.toString()}`;
}

export async function computeTotpCode(
  secretBase32: string,
  counter: number
): Promise<string> {
  if (typeof window === 'undefined' || !window.crypto?.subtle) {
    throw new Error('Web Crypto is unavailable in this browser.');
  }
  const keyBytes = decodeBase32(secretBase32);
  const keyBuffer = keyBytes.buffer.slice(
    keyBytes.byteOffset,
    keyBytes.byteOffset + keyBytes.byteLength
  ) as ArrayBuffer;
  const key = await window.crypto.subtle.importKey(
    'raw',
    keyBuffer,
    { name: 'HMAC', hash: 'SHA-1' },
    false,
    ['sign']
  );

  const msg = new ArrayBuffer(8);
  const view = new DataView(msg);
  const high = Math.floor(counter / 0x100000000);
  const low = counter >>> 0;
  view.setUint32(0, high, false);
  view.setUint32(4, low, false);

  const sig = new Uint8Array(await window.crypto.subtle.sign('HMAC', key, msg));
  const offset = sig[sig.length - 1] & 0x0f;
  const binCode =
    ((sig[offset] & 0x7f) << 24) |
    ((sig[offset + 1] & 0xff) << 16) |
    ((sig[offset + 2] & 0xff) << 8) |
    (sig[offset + 3] & 0xff);
  return String(binCode % 1_000_000).padStart(6, '0');
}

export function constantTimeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

export async function verifyTotpCode(
  secretBase32: string,
  rawCode: string,
  nowMs: number = Date.now(),
  windowSteps: number = 1
): Promise<boolean> {
  const clean = rawCode.replace(/\D/g, '');
  if (!/^\d{6}$/.test(clean) || !secretBase32) return false;
  const step = Math.floor(nowMs / 1000 / 30);
  for (let delta = -windowSteps; delta <= windowSteps; delta++) {
    const expected = await computeTotpCode(secretBase32, step + delta);
    if (constantTimeEqual(expected, clean)) {
      return true;
    }
  }
  return false;
}

export function generateBackupCodes(count: number = 8): string[] {
  const codes: string[] = [];
  const bytes = new Uint8Array(8);
  for (let i = 0; i < count; i++) {
    window.crypto.getRandomValues(bytes);
    let raw = '';
    for (let j = 0; j < 8; j++) {
      raw += BACKUP_ALPHABET[bytes[j] % BACKUP_ALPHABET.length];
    }
    codes.push(`${raw.slice(0, 4)}-${raw.slice(4)}`);
  }
  return codes;
}

export function normalizeBackupCodeInput(raw: string): string {
  return raw.toUpperCase().replace(/[^A-Z0-9]/g, '');
}

export async function hashAdminBackupCode(
  emailLower: string,
  rawCode: string
): Promise<string> {
  if (typeof window === 'undefined' || !window.crypto?.subtle) {
    throw new Error('Web Crypto is unavailable in this browser.');
  }
  const clean = normalizeBackupCodeInput(rawCode);
  const payload = `mm_2fa_backup:${normalizeAdminEmail(emailLower)}:${clean}`;
  const digest = await window.crypto.subtle.digest(
    'SHA-256',
    new TextEncoder().encode(payload)
  );
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

// ============================================================================
// Device / Browser Parser (honest, never fabricates IP)
// ============================================================================

export interface ParsedAdminDevice {
  device: string;
  browser: string;
  os: string;
}

export function parseAdminUserAgent(uaRaw?: string): ParsedAdminDevice {
  const ua =
    uaRaw ??
    (typeof navigator !== 'undefined' ? navigator.userAgent : '') ??
    '';
  if (!ua) {
    return { device: 'Unknown device', browser: 'Unknown browser', os: 'Unknown OS' };
  }

  let browser = 'Browser';
  if (/Edg\//i.test(ua)) browser = 'Edge';
  else if (/OPR\//i.test(ua) || /Opera/i.test(ua)) browser = 'Opera';
  else if (/Chrome\//i.test(ua) && !/Edg\//i.test(ua)) browser = 'Chrome';
  else if (/Firefox\//i.test(ua)) browser = 'Firefox';
  else if (/Safari\//i.test(ua) && !/Chrome\//i.test(ua)) browser = 'Safari';

  let os = 'Unknown OS';
  if (/Android/i.test(ua)) os = 'Android';
  else if (/iPhone|iPad|iPod/i.test(ua)) os = 'iOS';
  else if (/Windows NT/i.test(ua)) os = 'Windows';
  else if (/Mac OS X/i.test(ua)) os = 'macOS';
  else if (/Linux/i.test(ua)) os = 'Linux';

  const isMobile = /Android|iPhone|iPod|Mobile/i.test(ua);
  const isTablet = /iPad|Tablet/i.test(ua);
  const device = isTablet ? 'Tablet' : isMobile ? 'Mobile' : 'Desktop';

  return { device, browser, os };
}

export function generateSessionId(): string {
  if (typeof window !== 'undefined' && window.crypto?.randomUUID) {
    return window.crypto.randomUUID();
  }
  const bytes = new Uint8Array(16);
  if (typeof window !== 'undefined' && window.crypto?.getRandomValues) {
    window.crypto.getRandomValues(bytes);
  }
  return Array.from(bytes)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}
