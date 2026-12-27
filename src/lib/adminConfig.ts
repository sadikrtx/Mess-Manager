/**
 * ============================================================================
 * MESS MANAGER — SUPER ADMIN & APP VERSION CONFIGURATION
 * ============================================================================
 * OWNER ACTION REQUIRED BEFORE DEPLOYING TO PRODUCTION:
 * Replace the placeholder email below with your real Super Admin email(s)
 * AND mirror the exact same lowercase email(s) in `firestore.rules` inside
 * the `superAdminEmails()` helper function.
 *
 * Security note: This file is part of the client bundle for UI routing only.
 * Actual access enforcement is performed server-side in Cloud Firestore
 * Security Rules (`firestore.rules`).
 */
export const PRIMARY_SUPER_ADMIN_EMAIL = 'sadikrtx3060@gmail.com';

export const DEFAULT_SUPER_ADMIN_EMAILS: readonly string[] = [
  PRIMARY_SUPER_ADMIN_EMAIL,
];

function resolveSuperAdminEmails(): readonly string[] {
  const merged = new Set<string>(
    DEFAULT_SUPER_ADMIN_EMAILS.map((entry) => entry.trim().toLowerCase())
  );
  try {
    const metaEnv = (import.meta as unknown as { env?: Record<string, unknown> }).env;
    const raw = typeof metaEnv?.VITE_SUPER_ADMIN_EMAILS === 'string'
      ? metaEnv.VITE_SUPER_ADMIN_EMAILS
      : '';
    for (const part of raw.split(',')) {
      const normalized = part.trim().toLowerCase();
      if (/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalized)) {
        merged.add(normalized);
      }
    }
  } catch {
    // keep hardcoded default allowlist
  }
  return Array.from(merged);
}

export const SUPER_ADMIN_EMAILS: readonly string[] = resolveSuperAdminEmails();

/**
 * Single source of truth for the running app version (used by Admin System card,
 * App Update settings comparison, and the user-facing update banner).
 */
export const APP_VERSION = '1.0.0';

/**
 * Admin session idle timeout: 12 hours of inactivity forces re-login on /admin.
 */
export const ADMIN_IDLE_TIMEOUT_MS = 12 * 60 * 60 * 1000;

export type PlatformAdminRole = 'super_admin' | 'admin' | 'moderator' | 'support';
export type PlatformStaffRole = 'admin' | 'moderator' | 'support';

export const PLATFORM_ADMIN_ROLES: readonly PlatformAdminRole[] = [
  'super_admin',
  'admin',
  'moderator',
  'support',
];

export const PLATFORM_STAFF_ROLES: readonly PlatformStaffRole[] = [
  'admin',
  'moderator',
  'support',
];

export const ADMIN_ROLE_LABELS: Record<PlatformAdminRole, string> = {
  super_admin: 'সুপার অ্যাডমিন',
  admin: 'অ্যাডমিন',
  moderator: 'মডারেটর',
  support: 'সাপোর্ট',
};

export const ADMIN_ROLE_LABELS_EN: Record<PlatformAdminRole, string> = {
  super_admin: 'Super Admin',
  admin: 'Admin',
  moderator: 'Moderator',
  support: 'Support',
};

/**
 * Normalizes stored Firestore role strings (keeping legacy 'manager' mapped to 'moderator').
 */
export function normalizeStaffRole(raw?: unknown): PlatformStaffRole {
  if (raw === 'admin') return 'admin';
  if (raw === 'moderator' || raw === 'manager') return 'moderator';
  return 'support';
}

export function normalizeAdminRole(raw?: unknown): PlatformAdminRole {
  if (raw === 'super_admin') return 'super_admin';
  return normalizeStaffRole(raw);
}

export function getAdminRoleLabel(
  role: PlatformAdminRole | string,
  lang: 'bn' | 'en' = 'bn'
): string {
  const norm = normalizeAdminRole(role);
  return lang === 'en' ? ADMIN_ROLE_LABELS_EN[norm] : ADMIN_ROLE_LABELS[norm];
}

export function normalizeAdminEmail(email?: string | null): string {
  return (email ?? '').trim().toLowerCase();
}

export function isHardcodedSuperAdminOwner(email?: string | null): boolean {
  const normalized = normalizeAdminEmail(email);
  if (!normalized) return false;
  return DEFAULT_SUPER_ADMIN_EMAILS.some(
    (entry) => normalizeAdminEmail(entry) === normalized
  );
}

export function isSuperAdminEmail(email?: string | null): boolean {
  const normalized = normalizeAdminEmail(email);
  if (!normalized) return false;
  return SUPER_ADMIN_EMAILS.some(
    (entry) => normalizeAdminEmail(entry) === normalized
  );
}

export function isGmailAddress(email?: string | null): boolean {
  const normalized = normalizeAdminEmail(email);
  return /^[^\s@]+@(gmail|googlemail)\.com$/.test(normalized);
}

/**
 * Partially masks an email for display (e.g. "ow***@example.com").
 */
export function maskEmailForDisplay(email: string): string {
  const trimmed = email.trim();
  if (!trimmed) return '—';
  const atIdx = trimmed.indexOf('@');
  if (atIdx <= 0) return '***';
  const local = trimmed.slice(0, atIdx);
  const domain = trimmed.slice(atIdx + 1);
  const visible = local.length <= 2 ? local.slice(0, 1) : local.slice(0, 2);
  return `${visible}***@${domain}`;
}

/**
 * Partially masks a phone number so admin views never reveal full personal numbers.
 */
export function maskPhoneForDisplay(
  phone?: string | null,
  lang: 'bn' | 'en' = 'bn'
): string {
  const digits = (phone ?? '').replace(/[^\d+]/g, '');
  if (!digits) return lang === 'en' ? 'No phone' : 'তথ্য নেই';
  if (digits.length <= 5) return '***';
  return `${digits.slice(0, 3)}****${digits.slice(-3)}`;
}
