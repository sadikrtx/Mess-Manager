import {
  collection,
  doc,
  getDoc,
  getDocs,
  limit,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
  type Timestamp,
  type Unsubscribe,
} from 'firebase/firestore';
import { adminDb as db } from './firebase';
import {
  normalizeAdminEmail,
  type PlatformAdminRole,
  type PlatformStaffRole,
} from './adminConfig';
import { appendPlatformAudit } from './adminService';
import {
  DEFAULT_PERMISSION_MATRIX,
  generateBackupCodes,
  generateSessionId,
  hashAdminBackupCode,
  mergePermissionMatrix,
  parseAdminUserAgent,
  verifyTotpCode,
  constantTimeEqual,
  type PermissionMatrix,
} from './adminSecurityEngine';

const ADMIN_SID_STORAGE_PREFIX = 'mm_admin_sid_v1:';

function tsToMs(val: unknown): number | null {
  if (!val) return null;
  if (typeof val === 'number' && Number.isFinite(val)) return val;
  if (val instanceof Date) return val.getTime();
  if (typeof (val as Timestamp)?.toMillis === 'function') {
    return (val as Timestamp).toMillis();
  }
  return null;
}

// ============================================================================
// Permission Matrix & 2FA Policy (platformSettings)
// ============================================================================

export async function fetchPermissionMatrix(): Promise<PermissionMatrix> {
  try {
    const snap = await getDoc(doc(db, 'platformSettings', 'permissionMatrix'));
    if (!snap.exists()) return DEFAULT_PERMISSION_MATRIX;
    return mergePermissionMatrix(snap.data()?.matrix);
  } catch {
    return DEFAULT_PERMISSION_MATRIX;
  }
}

export function subscribePermissionMatrix(
  onUpdate: (matrix: PermissionMatrix) => void
): Unsubscribe {
  return onSnapshot(
    doc(db, 'platformSettings', 'permissionMatrix'),
    (snap) => {
      if (!snap.exists()) {
        onUpdate(DEFAULT_PERMISSION_MATRIX);
        return;
      }
      onUpdate(mergePermissionMatrix(snap.data()?.matrix));
    },
    () => {
      onUpdate(DEFAULT_PERMISSION_MATRIX);
    }
  );
}

export async function savePermissionMatrix(params: {
  matrix: PermissionMatrix;
  actorEmail: string;
}): Promise<void> {
  const actor = normalizeAdminEmail(params.actorEmail);
  const safeMatrix = mergePermissionMatrix(params.matrix);
  await setDoc(doc(db, 'platformSettings', 'permissionMatrix'), {
    matrix: safeMatrix,
    updatedByEmail: actor,
    updatedAt: serverTimestamp(),
  });
  await appendPlatformAudit({
    actorEmail: actor,
    action: 'permission_matrix_save',
    targetType: 'settings',
    targetId: 'permissionMatrix',
    details: 'রোল ভিত্তিক অনুমতি ম্যাট্রিক্স সংরক্ষণ করা হয়েছে',
  });
}

export interface AdminSecurityPolicy {
  require2FAForAllStaff: boolean;
  updatedByEmail: string | null;
  updatedAtMs: number | null;
}

const DEFAULT_POLICY: AdminSecurityPolicy = {
  require2FAForAllStaff: false,
  updatedByEmail: null,
  updatedAtMs: null,
};

export function subscribeSecurityPolicy(
  onUpdate: (policy: AdminSecurityPolicy) => void
): Unsubscribe {
  return onSnapshot(
    doc(db, 'platformSettings', 'securityPolicy'),
    (snap) => {
      if (!snap.exists()) {
        onUpdate(DEFAULT_POLICY);
        return;
      }
      const d = snap.data();
      onUpdate({
        require2FAForAllStaff: d.require2FAForAllStaff === true,
        updatedByEmail:
          typeof d.updatedByEmail === 'string' ? d.updatedByEmail : null,
        updatedAtMs: tsToMs(d.updatedAt),
      });
    },
    () => {
      onUpdate(DEFAULT_POLICY);
    }
  );
}

export async function saveSecurityPolicy(params: {
  require2FAForAllStaff: boolean;
  actorEmail: string;
  reason: string;
}): Promise<void> {
  const actor = normalizeAdminEmail(params.actorEmail);
  await setDoc(doc(db, 'platformSettings', 'securityPolicy'), {
    require2FAForAllStaff: params.require2FAForAllStaff,
    updatedByEmail: actor,
    updatedAt: serverTimestamp(),
  });
  await appendPlatformAudit({
    actorEmail: actor,
    action: '2fa_policy_change',
    targetType: 'settings',
    targetId: 'securityPolicy',
    reason: params.reason,
    details: params.require2FAForAllStaff
      ? 'সকল স্টাফের জন্য 2FA বাধ্যতামূলক করা হয়েছে'
      : 'সকল স্টাফের জন্য 2FA বাধ্যতামূলক নীতি বন্ধ করা হয়েছে',
  });
}

// ============================================================================
// Staff TOTP 2FA & Hashed One-Time Backup Codes (platformAdminSecurity/{email})
// ============================================================================

export interface AdminTwoFactorState {
  email: string;
  enabled: boolean;
  backupCodesRemaining: number;
  enabledAtMs: number | null;
  updatedAtMs: number | null;
}

export async function fetchAdminTwoFactorState(
  emailRaw: string
): Promise<AdminTwoFactorState> {
  const email = normalizeAdminEmail(emailRaw);
  try {
    const snap = await getDoc(doc(db, 'platformAdminSecurity', email));
    if (!snap.exists()) {
      return {
        email,
        enabled: false,
        backupCodesRemaining: 0,
        enabledAtMs: null,
        updatedAtMs: null,
      };
    }
    const d = snap.data();
    const hashes = Array.isArray(d.backupCodeHashes) ? d.backupCodeHashes : [];
    return {
      email,
      enabled: d.twoFactorEnabled === true && typeof d.totpSecretBase32 === 'string' && d.totpSecretBase32.length >= 16,
      backupCodesRemaining: hashes.length,
      enabledAtMs: tsToMs(d.enabledAt),
      updatedAtMs: tsToMs(d.updatedAt),
    };
  } catch {
    return {
      email,
      enabled: false,
      backupCodesRemaining: 0,
      enabledAtMs: null,
      updatedAtMs: null,
    };
  }
}

export function subscribeAdminTwoFactorState(
  emailRaw: string,
  onUpdate: (state: AdminTwoFactorState) => void
): Unsubscribe {
  const email = normalizeAdminEmail(emailRaw);
  return onSnapshot(
    doc(db, 'platformAdminSecurity', email),
    (snap) => {
      if (!snap.exists()) {
        onUpdate({
          email,
          enabled: false,
          backupCodesRemaining: 0,
          enabledAtMs: null,
          updatedAtMs: null,
        });
        return;
      }
      const d = snap.data();
      const hashes = Array.isArray(d.backupCodeHashes) ? d.backupCodeHashes : [];
      onUpdate({
        email,
        enabled: d.twoFactorEnabled === true && typeof d.totpSecretBase32 === 'string' && d.totpSecretBase32.length >= 16,
        backupCodesRemaining: hashes.length,
        enabledAtMs: tsToMs(d.enabledAt),
        updatedAtMs: tsToMs(d.updatedAt),
      });
    },
    () => {
      onUpdate({
        email,
        enabled: false,
        backupCodesRemaining: 0,
        enabledAtMs: null,
        updatedAtMs: null,
      });
    }
  );
}

/**
 * Enables TOTP 2FA after verifying the user's live 6-digit authenticator code.
 * Generates 8 one-time backup codes, stores ONLY SHA-256 hashes, and returns
 * the plaintext codes ONCE so the user can save them securely.
 */
export async function enableAdminTwoFactor(params: {
  email: string;
  secretBase32: string;
  verificationCode: string;
  actorEmail: string;
}): Promise<{ backupCodes: string[] }> {
  const email = normalizeAdminEmail(params.email);
  const actor = normalizeAdminEmail(params.actorEmail);
  const ok = await verifyTotpCode(params.secretBase32, params.verificationCode);
  if (!ok) {
    throw new Error('৬ অঙ্কের কোডটি সঠিক নয়। সময় ঠিক আছে কি না দেখে আবার চেষ্টা করুন।');
  }

  const backupCodes = generateBackupCodes(8);
  const backupCodeHashes = await Promise.all(
    backupCodes.map((code) => hashAdminBackupCode(email, code))
  );

  await setDoc(doc(db, 'platformAdminSecurity', email), {
    email,
    twoFactorEnabled: true,
    totpSecretBase32: params.secretBase32,
    backupCodeHashes,
    backupCodesRemaining: backupCodeHashes.length,
    enabledAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
    updatedByEmail: actor,
  });

  await appendPlatformAudit({
    actorEmail: actor,
    action: '2fa_enable',
    targetType: 'auth',
    targetId: email,
    details: 'TOTP 2FA চালু করা হয়েছে এবং ৮টি ওয়ান-টাইম ব্যাকআপ কোড তৈরি হয়েছে',
  });

  return { backupCodes };
}

/**
 * Verifies a login challenge using either a live 6-digit TOTP code OR a
 * single-use backup code (consuming and deleting its hash on success).
 */
export async function verifyAdminTwoFactorChallenge(params: {
  email: string;
  code: string;
}): Promise<{ ok: boolean; usedBackupCode: boolean; remainingBackups: number }> {
  const email = normalizeAdminEmail(params.email);
  const ref = doc(db, 'platformAdminSecurity', email);
  const snap = await getDoc(ref);
  if (!snap.exists()) {
    return { ok: false, usedBackupCode: false, remainingBackups: 0 };
  }
  const d = snap.data();
  const secret = typeof d.totpSecretBase32 === 'string' ? d.totpSecretBase32 : '';
  const hashes: string[] = Array.isArray(d.backupCodeHashes)
    ? d.backupCodeHashes.filter((h): h is string => typeof h === 'string')
    : [];

  const trimmed = params.code.trim();
  // Try TOTP 6-digit code first
  if (/^\d{6}$/.test(trimmed.replace(/\s+/g, ''))) {
    const valid = await verifyTotpCode(secret, trimmed);
    if (valid) {
      return { ok: true, usedBackupCode: false, remainingBackups: hashes.length };
    }
  }

  // Try one-time backup code (XXXX-XXXX)
  const inputHash = await hashAdminBackupCode(email, trimmed);
  const matchIdx = hashes.findIndex((stored) => constantTimeEqual(stored, inputHash));
  if (matchIdx >= 0) {
    const remaining = hashes.filter((_, idx) => idx !== matchIdx);
    await updateDoc(ref, {
      backupCodeHashes: remaining,
      backupCodesRemaining: remaining.length,
      updatedAt: serverTimestamp(),
      updatedByEmail: email,
    });
    await appendPlatformAudit({
      actorEmail: email,
      action: '2fa_backup_used',
      targetType: 'auth',
      targetId: email,
      details: `একটি ব্যাকআপ কোড ব্যবহৃত হয়েছে (বাকি ${remaining.length}টি)`,
    });
    return { ok: true, usedBackupCode: true, remainingBackups: remaining.length };
  }

  return { ok: false, usedBackupCode: false, remainingBackups: hashes.length };
}

/**
 * Disables 2FA after caller has already re-authenticated with password/Google
 * AND confirmed a valid current TOTP or one-time backup code.
 */
export async function disableAdminTwoFactor(params: {
  email: string;
  currentCode: string;
  actorEmail: string;
}): Promise<void> {
  const email = normalizeAdminEmail(params.email);
  const actor = normalizeAdminEmail(params.actorEmail);
  const check = await verifyAdminTwoFactorChallenge({
    email,
    code: params.currentCode,
  });
  if (!check.ok) {
    throw new Error('বর্তমান 2FA কোড বা ব্যাকআপ কোডটি সঠিক নয়।');
  }
  await setDoc(doc(db, 'platformAdminSecurity', email), {
    email,
    twoFactorEnabled: false,
    totpSecretBase32: null,
    backupCodeHashes: [],
    backupCodesRemaining: 0,
    enabledAt: null,
    updatedAt: serverTimestamp(),
    updatedByEmail: actor,
  });
  await appendPlatformAudit({
    actorEmail: actor,
    action: '2fa_disable',
    targetType: 'auth',
    targetId: email,
    details: 'পাসওয়ার্ড ও বর্তমান 2FA কোড যাচাই করে 2FA বন্ধ করা হয়েছে',
  });
}

// ============================================================================
// Staff Sessions & Real-Time Revocation (platformAdminSessions/{sessionId})
// ============================================================================

export interface AdminSessionDoc {
  sessionId: string;
  email: string;
  role: PlatformAdminRole;
  device: string;
  browser: string;
  os: string;
  ipHint: string | null;
  createdAtMs: number | null;
  lastActiveAtMs: number | null;
  revoked: boolean;
  revokedBy: string | null;
  revokedAtMs: number | null;
}

export function getLocalAdminSessionId(uid?: string | null): string | null {
  if (!uid || typeof window === 'undefined') return null;
  try {
    return window.localStorage.getItem(`${ADMIN_SID_STORAGE_PREFIX}${uid}`);
  } catch {
    return null;
  }
}

export function setLocalAdminSessionId(uid: string, sessionId: string): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(`${ADMIN_SID_STORAGE_PREFIX}${uid}`, sessionId);
  } catch {
    // ignore storage errors
  }
}

export function clearLocalAdminSessionId(uid?: string | null): void {
  if (!uid || typeof window === 'undefined') return;
  try {
    window.localStorage.removeItem(`${ADMIN_SID_STORAGE_PREFIX}${uid}`);
  } catch {
    // ignore storage errors
  }
}

export async function createAdminSessionDoc(params: {
  uid: string;
  email: string;
  role: PlatformAdminRole;
}): Promise<string> {
  const sessionId = generateSessionId();
  const email = normalizeAdminEmail(params.email);
  const info = parseAdminUserAgent();
  await setDoc(doc(db, 'platformAdminSessions', sessionId), {
    sessionId,
    email,
    role: params.role,
    device: info.device,
    browser: info.browser,
    os: info.os,
    ipHint: null,
    createdAt: serverTimestamp(),
    lastActiveAt: serverTimestamp(),
    revoked: false,
    revokedBy: null,
    revokedAt: null,
  });
  setLocalAdminSessionId(params.uid, sessionId);
  return sessionId;
}

export async function touchAdminSessionDoc(sessionId: string): Promise<void> {
  if (!sessionId) return;
  try {
    await updateDoc(doc(db, 'platformAdminSessions', sessionId), {
      lastActiveAt: serverTimestamp(),
    });
  } catch {
    // best-effort heartbeat
  }
}

export function subscribeAdminSessionDoc(
  sessionId: string,
  onRevoked: () => void
): Unsubscribe {
  return onSnapshot(
    doc(db, 'platformAdminSessions', sessionId),
    (snap) => {
      if (!snap.exists()) return;
      if (snap.data()?.revoked === true) {
        onRevoked();
      }
    },
    () => {
      // Do not falsely kick out on transient offline errors
    }
  );
}

export async function fetchAdminSessions(
  maxCount: number = 50
): Promise<AdminSessionDoc[]> {
  const snap = await getDocs(
    query(
      collection(db, 'platformAdminSessions'),
      orderBy('lastActiveAt', 'desc'),
      limit(Math.min(100, Math.max(10, maxCount)))
    )
  );
  return snap.docs.map((d) => {
    const raw = d.data();
    return {
      sessionId: d.id,
      email: typeof raw.email === 'string' ? raw.email : '',
      role: (raw.role === 'super_admin' || raw.role === 'admin' || raw.role === 'moderator'
        ? raw.role
        : raw.role === 'manager'
          ? 'moderator'
          : 'support') as PlatformAdminRole,
      device: typeof raw.device === 'string' ? raw.device : 'Desktop',
      browser: typeof raw.browser === 'string' ? raw.browser : 'Browser',
      os: typeof raw.os === 'string' ? raw.os : 'Unknown OS',
      ipHint: typeof raw.ipHint === 'string' ? raw.ipHint : null,
      createdAtMs: tsToMs(raw.createdAt),
      lastActiveAtMs: tsToMs(raw.lastActiveAt),
      revoked: raw.revoked === true,
      revokedBy: typeof raw.revokedBy === 'string' ? raw.revokedBy : null,
      revokedAtMs: tsToMs(raw.revokedAt),
    };
  });
}

export async function revokeAdminSessionDoc(params: {
  sessionId: string;
  targetEmail: string;
  actorEmail: string;
  reason?: string;
}): Promise<void> {
  const actor = normalizeAdminEmail(params.actorEmail);
  await updateDoc(doc(db, 'platformAdminSessions', params.sessionId), {
    revoked: true,
    revokedBy: actor,
    revokedAt: serverTimestamp(),
  });
  await appendPlatformAudit({
    actorEmail: actor,
    action: 'session_revoke',
    targetType: 'auth',
    targetId: params.targetEmail,
    reason: params.reason ?? 'সেশন বাতিল করা হয়েছে',
    details: `Session ${params.sessionId.slice(0, 8)}... বাতিল করা হয়েছে`,
  });
}

export async function revokeAllOtherAdminSessions(params: {
  email: string;
  keepSessionId: string | null;
  actorEmail: string;
  reason?: string;
}): Promise<number> {
  const actor = normalizeAdminEmail(params.actorEmail);
  const target = normalizeAdminEmail(params.email);
  const snap = await getDocs(
    query(
      collection(db, 'platformAdminSessions'),
      where('email', '==', target),
      where('revoked', '==', false)
    )
  );
  const batch = writeBatch(db);
  let count = 0;
  for (const d of snap.docs) {
    if (params.keepSessionId && d.id === params.keepSessionId) continue;
    batch.update(d.ref, {
      revoked: true,
      revokedBy: actor,
      revokedAt: serverTimestamp(),
    });
    count++;
  }
  if (count > 0) {
    await batch.commit();
    await appendPlatformAudit({
      actorEmail: actor,
      action: 'session_revoke_all',
      targetType: 'auth',
      targetId: target,
      reason: params.reason ?? 'অন্যান্য সকল সেশন বাতিল',
      details: `${count}টি সক্রিয় সেশন বাতিল করা হয়েছে`,
    });
  }
  return count;
}

// ============================================================================
// Staff Role Change Helper (with hard guards & audit)
// ============================================================================

export async function changePlatformStaffRole(params: {
  email: string;
  newRole: PlatformStaffRole;
  actorEmail: string;
  reason: string;
}): Promise<void> {
  const email = normalizeAdminEmail(params.email);
  const actor = normalizeAdminEmail(params.actorEmail);
  if (email === actor) {
    throw new Error('কেউ নিজের রোল পরিবর্তন করতে পারবেন না।');
  }
  if (!params.reason.trim() || params.reason.trim().length < 3) {
    throw new Error('রোল পরিবর্তনের কারণ লিখুন (কমপক্ষে ৩ অক্ষর)।');
  }
  await updateDoc(doc(db, 'platformAdmins', email), {
    role: params.newRole,
  });
  await appendPlatformAudit({
    actorEmail: actor,
    action: 'staff_role_change',
    targetType: 'staff',
    targetId: email,
    reason: params.reason.trim(),
    details: `নতুন রোল: ${params.newRole}`,
  });
}
