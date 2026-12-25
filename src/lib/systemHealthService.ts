import {
  collection,
  deleteDoc,
  doc,
  getCountFromServer,
  getDoc,
  getDocFromServer,
  getDocs,
  limit,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
  where,
  type Unsubscribe,
} from 'firebase/firestore';
import { adminDb, db } from './firebase';
import { APP_VERSION, normalizeAdminEmail } from './adminConfig';
import { appendPlatformAudit } from './adminService';
import { APP_ENV, IS_TEST_ENV } from './env';
import {
  buildBackupPayload,
  DEFAULT_SYSTEM_CONFIG,
  getBuildDeployInfo,
  normalizeSystemConfig,
  type BackupPayloadV1,
  type ClientErrorLogItem,
  type DeployInfo,
  type FeatureFlagsMap,
  type LatencyTestResult,
  type SystemConfigDoc,
} from './systemHealthEngine';

const SYSTEM_CONFIG_PATH = ['platformSettings', 'systemConfig'] as const;

function tsToMs(val: unknown): number {
  if (!val) return 0;
  if (val instanceof Timestamp) return val.toMillis();
  if (typeof val === 'object' && val !== null && 'toMillis' in val) {
    const fn = (val as { toMillis?: unknown }).toMillis;
    if (typeof fn === 'function') {
      const n = fn.call(val);
      return typeof n === 'number' && Number.isFinite(n) ? n : 0;
    }
  }
  if (typeof val === 'number' && Number.isFinite(val)) return val;
  return 0;
}

// ============================================================================
// Public Realtime Subscription (user-side maintenance banner & feature flags)
// ============================================================================

export function subscribeSystemConfig(
  onUpdate: (cfg: SystemConfigDoc) => void
): Unsubscribe {
  return onSnapshot(
    doc(db, SYSTEM_CONFIG_PATH[0], SYSTEM_CONFIG_PATH[1]),
    (snap) => {
      if (!snap.exists()) {
        onUpdate({
          ...DEFAULT_SYSTEM_CONFIG,
          flags: { ...DEFAULT_SYSTEM_CONFIG.flags },
        });
        return;
      }
      onUpdate(normalizeSystemConfig(snap.data()));
    },
    () => {
      // Fall back to defaults cleanly if offline or temporarily unreachable
      onUpdate({
        ...DEFAULT_SYSTEM_CONFIG,
        flags: { ...DEFAULT_SYSTEM_CONFIG.flags },
      });
    }
  );
}

// ============================================================================
// Admin Read / Write System Config (Feature Flags + Maintenance Mode)
// ============================================================================

export async function fetchSystemConfigAdmin(): Promise<SystemConfigDoc> {
  try {
    const snap = await getDocFromServer(doc(adminDb, SYSTEM_CONFIG_PATH[0], SYSTEM_CONFIG_PATH[1]));
    if (!snap.exists()) return { ...DEFAULT_SYSTEM_CONFIG, flags: { ...DEFAULT_SYSTEM_CONFIG.flags } };
    return normalizeSystemConfig(snap.data());
  } catch {
    const snap = await getDoc(doc(adminDb, SYSTEM_CONFIG_PATH[0], SYSTEM_CONFIG_PATH[1]));
    if (!snap.exists()) return { ...DEFAULT_SYSTEM_CONFIG, flags: { ...DEFAULT_SYSTEM_CONFIG.flags } };
    return normalizeSystemConfig(snap.data());
  }
}

export async function saveSystemConfigAdmin(params: {
  maintenanceMode: boolean;
  maintenanceMessage: string;
  flags: FeatureFlagsMap;
  actorEmail: string;
  reason: string;
}): Promise<SystemConfigDoc> {
  const emailLower = normalizeAdminEmail(params.actorEmail);
  const cleanMsg = params.maintenanceMessage.trim().slice(0, 300);
  const cleanFlags: FeatureFlagsMap = {
    feed: params.flags.feed !== false,
    promo: params.flags.promo !== false,
    broadcast: params.flags.broadcast !== false,
    registration: params.flags.registration !== false,
    seat: params.flags.seat !== false,
    chat: params.flags.chat !== false,
    poll: params.flags.poll !== false,
  };

  // Strictly 5 keys to match Firestore rule `iSz(5)`
  await setDoc(doc(adminDb, SYSTEM_CONFIG_PATH[0], SYSTEM_CONFIG_PATH[1]), {
    maintenanceMode: params.maintenanceMode,
    maintenanceMessage: cleanMsg,
    flags: cleanFlags,
    updatedByEmail: emailLower,
    updatedAt: serverTimestamp(),
  });

  await appendPlatformAudit({
    actorEmail: emailLower,
    action: 'app_update_save',
    targetType: 'settings',
    targetId: 'systemConfig',
    reason: params.reason.trim().slice(0, 300),
    details: `maint=${params.maintenanceMode ? 'ON' : 'OFF'} · feed=${cleanFlags.feed ? 1 : 0} promo=${cleanFlags.promo ? 1 : 0} bcast=${cleanFlags.broadcast ? 1 : 0} reg=${cleanFlags.registration ? 1 : 0} seat=${cleanFlags.seat ? 1 : 0} chat=${cleanFlags.chat ? 1 : 0} poll=${cleanFlags.poll ? 1 : 0}`,
  });

  return {
    maintenanceMode: params.maintenanceMode,
    maintenanceMessage: cleanMsg,
    flags: cleanFlags,
    updatedByEmail: emailLower,
    updatedAtMs: Date.now(),
  };
}

// ============================================================================
// Health Grid & Live Firestore Read Latency Test
// ============================================================================

export interface ExtendedSystemHealth {
  appVersion: string;
  environment: string;
  isTestEnv: boolean;
  firestoreConnected: boolean;
  initialPingMs: number | null;
  usersCount: number | null;
  messesCount: number | null;
  openReportsCount: number | null;
  openErrorsCount: number | null;
  storageUsedBytes: number | null;
  storageQuotaBytes: number | null;
  deployInfo: DeployInfo;
  checkedAtMs: number;
}

export async function runFirestoreLatencyTest(): Promise<LatencyTestResult> {
  const samplesMs: number[] = [];
  const ref = doc(adminDb, SYSTEM_CONFIG_PATH[0], SYSTEM_CONFIG_PATH[1]);
  try {
    for (let i = 0; i < 3; i += 1) {
      const start = performance.now();
      await getDocFromServer(ref);
      const elapsed = Math.max(1, Math.round(performance.now() - start));
      samplesMs.push(elapsed);
    }
    const minMs = Math.min(...samplesMs);
    const maxMs = Math.max(...samplesMs);
    const avgMs = Math.round(samplesMs.reduce((s, n) => s + n, 0) / samplesMs.length);
    return { ok: true, samplesMs, avgMs, minMs, maxMs, testedAtMs: Date.now() };
  } catch (err) {
    return {
      ok: false,
      samplesMs,
      avgMs: 0,
      minMs: 0,
      maxMs: 0,
      testedAtMs: Date.now(),
      error: err instanceof Error ? err.message : 'Ping failed',
    };
  }
}

export async function fetchExtendedSystemHealth(envLabel: string): Promise<ExtendedSystemHealth> {
  const pingStart = performance.now();
  const pingOk = await getDocFromServer(doc(adminDb, SYSTEM_CONFIG_PATH[0], SYSTEM_CONFIG_PATH[1]))
    .then(() => true)
    .catch(() => false);
  const initialPingMs = pingOk ? Math.max(1, Math.round(performance.now() - pingStart)) : null;

  const [usersCount, messesCount, openReportsCount, openErrorsCount] = await Promise.all([
    getCountFromServer(collection(adminDb, 'users'))
      .then((s) => s.data().count)
      .catch(() => null),
    getCountFromServer(collection(adminDb, 'messes'))
      .then((s) => s.data().count)
      .catch(() => null),
    getCountFromServer(query(collection(adminDb, 'toLetReports'), where('status', '==', 'open')))
      .then((s) => s.data().count)
      .catch(() => null),
    getCountFromServer(query(collection(adminDb, 'clientErrorLogs'), where('resolved', '==', false)))
      .then((s) => s.data().count)
      .catch(() => null),
  ]);

  let storageUsedBytes: number | null = null;
  let storageQuotaBytes: number | null = null;
  try {
    if (typeof navigator !== 'undefined' && navigator.storage?.estimate) {
      const est = await navigator.storage.estimate();
      if (typeof est.usage === 'number') storageUsedBytes = est.usage;
      if (typeof est.quota === 'number') storageQuotaBytes = est.quota;
    }
  } catch {
    storageUsedBytes = null;
    storageQuotaBytes = null;
  }

  return {
    appVersion: APP_VERSION,
    environment: envLabel,
    isTestEnv: IS_TEST_ENV,
    firestoreConnected: pingOk,
    initialPingMs,
    usersCount,
    messesCount,
    openReportsCount,
    openErrorsCount,
    storageUsedBytes,
    storageQuotaBytes,
    deployInfo: getBuildDeployInfo(),
    checkedAtMs: Date.now(),
  };
}

// ============================================================================
// Client Error Log Viewer
// ============================================================================

export async function fetchClientErrorLogs(maxCount = 100): Promise<ClientErrorLogItem[]> {
  const snap = await getDocs(
    query(
      collection(adminDb, 'clientErrorLogs'),
      orderBy('createdAt', 'desc'),
      limit(Math.min(200, Math.max(10, maxCount)))
    )
  );
  return snap.docs.map((d) => {
    const raw = d.data();
    const src = raw.source;
    const source: ClientErrorLogItem['source'] =
      src === 'boundary' || src === 'window' || src === 'promise' ? src : 'manual';
    return {
      id: d.id,
      message: String(raw.message ?? 'Unknown error'),
      stack: String(raw.stack ?? ''),
      route: String(raw.route ?? '/'),
      source,
      resolved: raw.resolved === true,
      userAgent: String(raw.userAgent ?? 'unknown'),
      createdAtMs: tsToMs(raw.createdAt),
    };
  });
}

export async function setClientErrorResolved(params: {
  id: string;
  resolved: boolean;
  actorEmail: string;
}): Promise<void> {
  await updateDoc(doc(adminDb, 'clientErrorLogs', params.id), {
    resolved: params.resolved,
  });
  await appendPlatformAudit({
    actorEmail: normalizeAdminEmail(params.actorEmail),
    action: 'app_update_save',
    targetType: 'settings',
    targetId: `errorLog:${params.id}`,
    reason: params.resolved ? 'Marked error resolved' : 'Reopened error log',
  });
}

export async function deleteClientErrorLog(params: {
  id: string;
  actorEmail: string;
}): Promise<void> {
  await deleteDoc(doc(adminDb, 'clientErrorLogs', params.id));
  await appendPlatformAudit({
    actorEmail: normalizeAdminEmail(params.actorEmail),
    action: 'app_update_save',
    targetType: 'settings',
    targetId: `errorLog:${params.id}`,
    reason: 'Deleted error log entry',
  });
}

// ============================================================================
// Backup Export JSON (Zero Secrets) & Safe Settings Import
// ============================================================================

export async function exportPlatformBackupJson(actorEmail: string): Promise<{
  jsonText: string;
  usersCount: number;
  messesCount: number;
  settingsCount: number;
}> {
  const [usersSnap, messesSnap, sysSnap, updSnap, tplSnap] = await Promise.all([
    getDocs(query(collection(adminDb, 'users'), limit(500))),
    getDocs(query(collection(adminDb, 'messes'), limit(500))),
    getDoc(doc(adminDb, 'platformSettings', 'systemConfig')).catch(() => null),
    getDoc(doc(adminDb, 'platformSettings', 'appUpdate')).catch(() => null),
    getDoc(doc(adminDb, 'platformSettings', 'broadcastTemplates')).catch(() => null),
  ]);

  const settings: Record<string, Record<string, unknown> | null> = {
    systemConfig: sysSnap && sysSnap.exists() ? sysSnap.data() : null,
    appUpdate: updSnap && updSnap.exists() ? updSnap.data() : null,
    broadcastTemplates: tplSnap && tplSnap.exists() ? tplSnap.data() : null,
  };

  const payload = buildBackupPayload({
    users: usersSnap.docs.map((d) => ({ id: d.id, data: d.data() })),
    messes: messesSnap.docs.map((d) => ({ id: d.id, data: d.data() })),
    settings,
    appVersion: APP_VERSION,
    environment: IS_TEST_ENV ? 'TEST' : APP_ENV.toUpperCase(),
  });

  await appendPlatformAudit({
    actorEmail: normalizeAdminEmail(actorEmail),
    action: 'app_update_save',
    targetType: 'settings',
    targetId: 'backup_export',
    reason: 'Exported sanitized JSON backup',
    details: `${payload.data.users.length} users · ${payload.data.messes.length} messes · ${Object.keys(payload.data.settings).length} settings`,
  });

  return {
    jsonText: JSON.stringify(payload, null, 2),
    usersCount: payload.data.users.length,
    messesCount: payload.data.messes.length,
    settingsCount: Object.keys(payload.data.settings).length,
  };
}

export async function applySafeSettingsImport(params: {
  payload: BackupPayloadV1;
  actorEmail: string;
}): Promise<{ appliedKeys: string[] }> {
  const emailLower = normalizeAdminEmail(params.actorEmail);
  const appliedKeys: string[] = [];
  const rawSys = params.payload.data.settings.systemConfig;
  if (rawSys && typeof rawSys === 'object') {
    const cfg = normalizeSystemConfig(rawSys as Record<string, unknown>);
    await setDoc(doc(adminDb, 'platformSettings', 'systemConfig'), {
      maintenanceMode: cfg.maintenanceMode,
      maintenanceMessage: cfg.maintenanceMessage,
      flags: cfg.flags,
      updatedByEmail: emailLower,
      updatedAt: serverTimestamp(),
    });
    appliedKeys.push('systemConfig');
  }

  const rawTpl = params.payload.data.settings.broadcastTemplates;
  if (
    rawTpl &&
    typeof rawTpl === 'object' &&
    Array.isArray((rawTpl as { items?: unknown }).items)
  ) {
    await setDoc(doc(adminDb, 'platformSettings', 'broadcastTemplates'), {
      items: ((rawTpl as { items: unknown[] }).items).slice(0, 30),
      updatedByEmail: emailLower,
      updatedAt: serverTimestamp(),
    });
    appliedKeys.push('broadcastTemplates');
  }

  await appendPlatformAudit({
    actorEmail: emailLower,
    action: 'app_update_save',
    targetType: 'settings',
    targetId: 'backup_import',
    reason: 'Confirmed settings restore from backup JSON',
    details: appliedKeys.length > 0 ? `Restored: ${appliedKeys.join(', ')}` : 'Preview confirmed (no settings keys applied)',
  });

  return { appliedKeys };
}
