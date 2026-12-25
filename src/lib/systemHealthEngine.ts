import type { PlatformAuditItem } from './adminService';
import { maskEmailForDisplay } from './adminConfig';

export type FeatureFlagKey =
  | 'feed'
  | 'promo'
  | 'broadcast'
  | 'registration'
  | 'seat'
  | 'chat'
  | 'poll';

export interface FeatureFlagsMap {
  feed: boolean;
  promo: boolean;
  broadcast: boolean;
  registration: boolean;
  seat: boolean;
  chat: boolean;
  poll: boolean;
}

export interface SystemConfigDoc {
  maintenanceMode: boolean;
  maintenanceMessage: string;
  flags: FeatureFlagsMap;
  updatedByEmail: string | null;
  updatedAtMs: number | null;
}

export interface ClientErrorLogItem {
  id: string;
  message: string;
  stack: string;
  route: string;
  source: 'boundary' | 'window' | 'promise' | 'manual';
  resolved: boolean;
  userAgent: string;
  createdAtMs: number;
}

export interface LatencyTestResult {
  ok: boolean;
  samplesMs: number[];
  avgMs: number;
  minMs: number;
  maxMs: number;
  testedAtMs: number;
  error?: string;
}

export interface DeployInfo {
  commitSha: string | null;
  deployedAt: string | null;
}

export interface BackupPayloadV1 {
  schemaVersion: 1;
  exportedAt: string;
  appVersion: string;
  environment: string;
  strippedFields: string[];
  data: {
    users: Array<Record<string, unknown>>;
    messes: Array<Record<string, unknown>>;
    settings: Record<string, unknown>;
  };
}

export interface BackupImportPreview {
  schemaVersion: number;
  exportedAt: string | null;
  appVersion: string | null;
  environment: string | null;
  usersCount: number;
  messesCount: number;
  settingsKeys: string[];
  hasSystemConfig: boolean;
  hasBroadcastTemplates: boolean;
  warnings: string[];
}

export const DEFAULT_FEATURE_FLAGS: FeatureFlagsMap = {
  feed: true,
  promo: true,
  broadcast: true,
  registration: true,
  seat: true,
  chat: true,
  poll: true,
};

export const DEFAULT_SYSTEM_CONFIG: SystemConfigDoc = {
  maintenanceMode: false,
  maintenanceMessage: '',
  flags: { ...DEFAULT_FEATURE_FLAGS },
  updatedByEmail: null,
  updatedAtMs: null,
};

export const FEATURE_FLAG_META: Array<{
  key: FeatureFlagKey;
  bn: string;
  en: string;
  descBn: string;
  descEn: string;
}> = [
  {
    key: 'feed',
    bn: 'কমিউনিটি ফিড',
    en: 'Community Feed',
    descBn: 'রুম খোঁজা, টিপস ও ফিড মন্তব্য (/app/feed)',
    descEn: 'Room-seeking posts, tips & comments (/app/feed)',
  },
  {
    key: 'promo',
    bn: 'ক্রস-প্রোমো ব্যানার',
    en: 'Cross-Promo Banners',
    descBn: 'হোম ও ফিডে নিজস্ব ফ্রি প্রোডাক্ট প্রোমো কার্ড দেখানো',
    descEn: 'Shows own free product promo cards across home & feed',
  },
  {
    key: 'broadcast',
    bn: 'ব্রডকাস্ট / ঘোষণা',
    en: 'Broadcasts & Notices',
    descBn: 'প্ল্যাটফর্ম নোটিশ ও অ্যাডমিন ঘোষণা ডেলিভারি',
    descEn: 'Platform notices and admin broadcast delivery',
  },
  {
    key: 'registration',
    bn: 'নতুন নিবন্ধন (Registration)',
    en: 'New User Registration',
    descBn: 'নতুন ইউজার সাইনআপ চালু বা সাময়িকভাবে বন্ধ রাখা',
    descEn: 'Allow or temporarily pause new account signups',
  },
  {
    key: 'seat',
    bn: 'সিট / টু-লেট',
    en: 'Seat / To-Let',
    descBn: 'সিট খোঁজা ও টু-লেট পোস্ট (/find-seat, /app/to-let)',
    descEn: 'Public seat search & manage To-Let (/find-seat, /app/to-let)',
  },
  {
    key: 'chat',
    bn: 'মেস চ্যাট',
    en: 'Mess Chat',
    descBn: 'রিয়েলটাইম মেস গ্রুপ চ্যাট (/app/chat)',
    descEn: 'Real-time mess group chat (/app/chat)',
  },
  {
    key: 'poll',
    bn: 'ভোট ও নির্বাচন',
    en: 'Polls & Elections',
    descBn: 'পোল তৈরি, ভোট ও ম্যানেজার নির্বাচন (/app/polls)',
    descEn: 'Poll creation, voting & elections (/app/polls)',
  },
];

const SECRET_KEY_RE =
  /(secret|password|token|fcm|apikey|api_key|codehash|verificationproof|credential|cookie|session|authkey|privatekey)/i;
const PII_KEY_RE = /^(phone|mobile|exactAddress|emailVerified|revealedPhone|revealedAddress)$/i;
const EMAIL_MASK_KEY_RE = /(email)$/i;

export const STRIPPED_BACKUP_FIELDS = [
  'fcmTokens',
  'password',
  'tokens',
  'secrets',
  'codeHash',
  'verificationProofHash',
  'phone / mobile',
  'exactAddress',
  'email (masked)',
];

export function normalizeSystemConfig(raw: Record<string, unknown> | null | undefined): SystemConfigDoc {
  if (!raw || typeof raw !== 'object') {
    return {
      ...DEFAULT_SYSTEM_CONFIG,
      flags: { ...DEFAULT_FEATURE_FLAGS },
    };
  }
  const rawFlags =
    raw.flags && typeof raw.flags === 'object' ? (raw.flags as Record<string, unknown>) : {};
  let updatedAtMs: number | null = null;
  if (raw.updatedAt && typeof raw.updatedAt === 'object' && 'toMillis' in raw.updatedAt) {
    const fn = (raw.updatedAt as { toMillis?: unknown }).toMillis;
    if (typeof fn === 'function') {
      const v = fn.call(raw.updatedAt);
      if (typeof v === 'number' && Number.isFinite(v)) updatedAtMs = v;
    }
  } else if (typeof raw.updatedAt === 'number' && Number.isFinite(raw.updatedAt)) {
    updatedAtMs = raw.updatedAt;
  }

  return {
    maintenanceMode: raw.maintenanceMode === true,
    maintenanceMessage:
      typeof raw.maintenanceMessage === 'string' ? raw.maintenanceMessage.slice(0, 300) : '',
    flags: {
      feed: rawFlags.feed !== false,
      promo: rawFlags.promo !== false,
      broadcast: rawFlags.broadcast !== false,
      registration: rawFlags.registration !== false,
      seat: rawFlags.seat !== false,
      chat: rawFlags.chat !== false,
      poll: rawFlags.poll !== false,
    },
    updatedByEmail: typeof raw.updatedByEmail === 'string' ? raw.updatedByEmail : null,
    updatedAtMs,
  };
}

export function sanitizeValueForExport(value: unknown, depth = 0): unknown {
  if (depth > 6) return null;
  if (value === null || value === undefined) return value;
  if (typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean') {
    return value;
  }
  if (typeof value === 'object' && 'toDate' in value && typeof (value as { toDate?: unknown }).toDate === 'function') {
    try {
      return ((value as { toDate: () => Date }).toDate()).toISOString();
    } catch {
      return null;
    }
  }
  if (Array.isArray(value)) {
    return value.map((item) => sanitizeValueForExport(item, depth + 1));
  }
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
    if (SECRET_KEY_RE.test(k) || PII_KEY_RE.test(k)) continue;
    if (EMAIL_MASK_KEY_RE.test(k) && typeof v === 'string' && v.includes('@')) {
      out[k] = maskEmailForDisplay(v);
      continue;
    }
    out[k] = sanitizeValueForExport(v, depth + 1);
  }
  return out;
}

export function buildBackupPayload(params: {
  users: Array<{ id: string; data: Record<string, unknown> }>;
  messes: Array<{ id: string; data: Record<string, unknown> }>;
  settings: Record<string, Record<string, unknown> | null>;
  appVersion: string;
  environment: string;
}): BackupPayloadV1 {
  const cleanSettings: Record<string, unknown> = {};
  for (const [key, val] of Object.entries(params.settings)) {
    if (!val) continue;
    cleanSettings[key] = sanitizeValueForExport(val);
  }
  return {
    schemaVersion: 1,
    exportedAt: new Date().toISOString(),
    appVersion: params.appVersion,
    environment: params.environment,
    strippedFields: [...STRIPPED_BACKUP_FIELDS],
    data: {
      users: params.users.map((u) => ({
        id: u.id,
        ...(sanitizeValueForExport(u.data) as Record<string, unknown>),
      })),
      messes: params.messes.map((m) => ({
        id: m.id,
        ...(sanitizeValueForExport(m.data) as Record<string, unknown>),
      })),
      settings: cleanSettings,
    },
  };
}

export function parseAndValidateBackupJson(
  rawText: string
):
  | { ok: true; payload: BackupPayloadV1; preview: BackupImportPreview }
  | { ok: false; errorBn: string; errorEn: string } {
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawText);
  } catch {
    return {
      ok: false,
      errorBn: 'JSON ফাইলটি পড়া যায়নি। সঠিক ব্যাকআপ ফাইল নির্বাচন করুন।',
      errorEn: 'Could not parse JSON file. Select a valid backup export.',
    };
  }
  if (!parsed || typeof parsed !== 'object') {
    return {
      ok: false,
      errorBn: 'অবৈধ ব্যাকআপ ফরম্যাট।',
      errorEn: 'Invalid backup format.',
    };
  }
  const obj = parsed as Record<string, unknown>;
  const data = obj.data && typeof obj.data === 'object' ? (obj.data as Record<string, unknown>) : null;
  if (!data || !Array.isArray(data.users) || !Array.isArray(data.messes)) {
    return {
      ok: false,
      errorBn: 'ব্যাকআপ ফাইলে data.users বা data.messes পাওয়া যায়নি।',
      errorEn: 'Backup file is missing data.users or data.messes arrays.',
    };
  }
  const settingsObj =
    data.settings && typeof data.settings === 'object'
      ? (data.settings as Record<string, unknown>)
      : {};
  const settingsKeys = Object.keys(settingsObj);
  const warnings: string[] = [];
  if (obj.schemaVersion !== 1) {
    warnings.push(`Unexpected schemaVersion: ${String(obj.schemaVersion ?? 'missing')}`);
  }
  if (settingsKeys.length === 0) {
    warnings.push('No settings records found to restore.');
  }
  const payload: BackupPayloadV1 = {
    schemaVersion: 1,
    exportedAt: typeof obj.exportedAt === 'string' ? obj.exportedAt : '',
    appVersion: typeof obj.appVersion === 'string' ? obj.appVersion : 'unknown',
    environment: typeof obj.environment === 'string' ? obj.environment : 'unknown',
    strippedFields: Array.isArray(obj.strippedFields)
      ? obj.strippedFields.filter((x): x is string => typeof x === 'string')
      : [],
    data: {
      users: data.users as Array<Record<string, unknown>>,
      messes: data.messes as Array<Record<string, unknown>>,
      settings: settingsObj,
    },
  };
  return {
    ok: true,
    payload,
    preview: {
      schemaVersion: typeof obj.schemaVersion === 'number' ? obj.schemaVersion : 0,
      exportedAt: typeof obj.exportedAt === 'string' ? obj.exportedAt : null,
      appVersion: typeof obj.appVersion === 'string' ? obj.appVersion : null,
      environment: typeof obj.environment === 'string' ? obj.environment : null,
      usersCount: data.users.length,
      messesCount: data.messes.length,
      settingsKeys,
      hasSystemConfig: Boolean(settingsObj.systemConfig && typeof settingsObj.systemConfig === 'object'),
      hasBroadcastTemplates: Boolean(
        settingsObj.broadcastTemplates && typeof settingsObj.broadcastTemplates === 'object'
      ),
      warnings,
    },
  };
}

function escapeCsvCell(val: unknown): string {
  const s = val === null || val === undefined ? '' : String(val);
  const safe = /^[=+\-@]/.test(s) ? `'${s}` : s;
  if (/[",\n\r]/.test(safe)) {
    return `"${safe.replace(/"/g, '""')}"`;
  }
  return safe;
}

export function buildAuditCsv(logs: ReadonlyArray<PlatformAuditItem>): string {
  const header = ['Time (ISO)', 'Actor Email', 'Action', 'Target Type', 'Target ID', 'Reason', 'Details'];
  const rows = logs.map((l) => [
    l.atMs ? new Date(l.atMs).toISOString() : '',
    l.actorEmail,
    l.action,
    l.targetType,
    l.targetId ?? '',
    l.reason ?? '',
    l.details ?? '',
  ]);
  return '\uFEFF' + [header, ...rows].map((r) => r.map(escapeCsvCell).join(',')).join('\r\n');
}

export function classifyLatency(avgMs: number): 'fast' | 'normal' | 'slow' {
  if (avgMs < 250) return 'fast';
  if (avgMs < 700) return 'normal';
  return 'slow';
}

export function getBuildDeployInfo(): DeployInfo {
  const env = import.meta.env as Record<string, string | undefined>;
  const commitSha = env.VITE_BUILD_SHA?.trim() || null;
  const deployedAt = env.VITE_DEPLOY_TIME?.trim() || null;
  return { commitSha, deployedAt };
}
