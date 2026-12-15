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
export const SUPER_ADMIN_EMAILS: readonly string[] = [
  'owner-super-admin@example.com',
];

/**
 * Single source of truth for the running app version (used by Admin System card,
 * App Update settings comparison, and the user-facing update banner).
 */
export const APP_VERSION = '1.0.0';

/**
 * Admin session idle timeout: 12 hours of inactivity forces re-login on /admin.
 */
export const ADMIN_IDLE_TIMEOUT_MS = 12 * 60 * 60 * 1000;

export type PlatformAdminRole = 'super_admin' | 'manager' | 'support';
export type PlatformStaffRole = 'manager' | 'support';

export const ADMIN_ROLE_LABELS: Record<PlatformAdminRole, string> = {
  super_admin: 'সুপার অ্যাডমিন',
  manager: 'ব্যবস্থাপক',
  support: 'সহায়ক',
};

export function normalizeAdminEmail(email?: string | null): string {
  return (email ?? '').trim().toLowerCase();
}

export function isSuperAdminEmail(email?: string | null): boolean {
  const normalized = normalizeAdminEmail(email);
  if (!normalized) return false;
  return SUPER_ADMIN_EMAILS.some(
    (entry) => normalizeAdminEmail(entry) === normalized
  );
}

/**
 * Partially masks an email for display in Staff & Security (e.g. "ow***@example.com").
 */
export function maskEmailForDisplay(email: string): string {
  const trimmed = email.trim();
  const atIdx = trimmed.indexOf('@');
  if (atIdx <= 0) return '***';
  const local = trimmed.slice(0, atIdx);
  const domain = trimmed.slice(atIdx + 1);
  const visible = local.length <= 2 ? local.slice(0, 1) : local.slice(0, 2);
  return `${visible}***@${domain}`;
}
