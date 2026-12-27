import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  AlertCircle,
  AlertTriangle,
  Bug,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Database,
  Download,
  FileJson,
  FileSpreadsheet,
  Flag,
  Gauge,
  HardDrive,
  Loader2,
  Lock,
  Power,
  RefreshCw,
  ScrollText,
  Search,
  Server,
  ShieldCheck,
  Trash2,
  Upload,
  Users,
  Wrench,
  XCircle,
} from 'lucide-react';
import { AdminPageHeader } from './AdminPageHeader';
import { DangerConfirmModal } from './DangerConfirmModal';
import { usePreferences } from '../../contexts/PreferencesContext';
import { useToast } from '../../contexts/ToastContext';
import type { PlatformAdminRole } from '../../lib/adminConfig';
import {
  fetchPlatformAuditLogs,
  type PlatformAuditItem,
} from '../../lib/adminService';
import { getSafeUiErrorMessage } from '../../lib/authErrors';
import { getTodayDhakaYMD } from '../../lib/dateUtils';
import { APP_ENV, IS_TEST_ENV } from '../../lib/env';
import {
  buildAuditCsv,
  classifyLatency,
  FEATURE_FLAG_META,
  parseAndValidateBackupJson,
  STRIPPED_BACKUP_FIELDS,
  type BackupImportPreview,
  type BackupPayloadV1,
  type ClientErrorLogItem,
  type FeatureFlagKey,
  type LatencyTestResult,
  type SystemConfigDoc,
} from '../../lib/systemHealthEngine';
import {
  applySafeSettingsImport,
  deleteClientErrorLog,
  exportPlatformBackupJson,
  fetchClientErrorLogs,
  fetchExtendedSystemHealth,
  fetchSystemConfigAdmin,
  runFirestoreLatencyTest,
  saveSystemConfigAdmin,
  setClientErrorResolved,
  type ExtendedSystemHealth,
} from '../../lib/systemHealthService';

export type SystemSubTab = 'health' | 'errors' | 'controls' | 'backup' | 'audit';

interface AdminSystemTabProps {
  actorEmail: string;
  adminRole: PlatformAdminRole;
  initialSubTab?: SystemSubTab;
}

function formatBytes(bytes: number | null): string | null {
  if (bytes === null || !Number.isFinite(bytes)) return null;
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}

function formatDhakaTime(ms: number | null | undefined): string {
  if (!ms || !Number.isFinite(ms)) return '—';
  try {
    return new Intl.DateTimeFormat('en-GB', {
      timeZone: 'Asia/Dhaka',
      day: '2-digit',
      month: 'short',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hour12: false,
    }).format(new Date(ms));
  } catch {
    return '—';
  }
}

function downloadTextFile(content: string, filename: string, mime: string): void {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export const AdminSystemTab: React.FC<AdminSystemTabProps> = ({
  actorEmail,
  adminRole,
  initialSubTab,
}) => {
  const { lang } = usePreferences();
  const bn = lang !== 'en';
  const { showToast } = useToast();
  const isSuper = adminRole === 'super_admin';
  const canEdit = isSuper;
  const [importConfirmOpen, setImportConfirmOpen] = useState(false);

  const [subTab, setSubTab] = useState<SystemSubTab>(initialSubTab || 'health');

  useEffect(() => {
    if (initialSubTab) setSubTab(initialSubTab);
  }, [initialSubTab]);

  // Health state
  const [info, setInfo] = useState<ExtendedSystemHealth | null>(null);
  const [healthLoading, setHealthLoading] = useState(true);
  const [healthError, setHealthError] = useState<string | null>(null);
  const [latency, setLatency] = useState<LatencyTestResult | null>(null);
  const [testingLatency, setTestingLatency] = useState(false);

  // Controls (Feature flags + Maintenance)
  const [sysConfig, setSysConfig] = useState<SystemConfigDoc | null>(null);
  const [controlsLoading, setControlsLoading] = useState(true);
  const [maintDraftMsg, setMaintDraftMsg] = useState('');
  const [savingControl, setSavingControl] = useState(false);
  const [pendingFlagConfirm, setPendingFlagConfirm] = useState<{
    key: FeatureFlagKey;
    nextVal: boolean;
  } | null>(null);
  const [pendingMaintConfirm, setPendingMaintConfirm] = useState<boolean | null>(null);

  // Error Logs state
  const [errorLogs, setErrorLogs] = useState<ClientErrorLogItem[]>([]);
  const [errorsLoading, setErrorsLoading] = useState(false);
  const [errorFilter, setErrorFilter] = useState<'all' | 'open' | 'resolved'>('all');
  const [errorSearch, setErrorSearch] = useState('');
  const [expandedErrorId, setExpandedErrorId] = useState<string | null>(null);
  const [errorBusyId, setErrorBusyId] = useState<string | null>(null);
  const [deleteConfirmErr, setDeleteConfirmErr] = useState<ClientErrorLogItem | null>(null);

  // Backup state
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [exportingBackup, setExportingBackup] = useState(false);
  const [importError, setImportError] = useState<string | null>(null);
  const [importCandidate, setImportCandidate] = useState<{
    fileName: string;
    payload: BackupPayloadV1;
    preview: BackupImportPreview;
  } | null>(null);
  const [importingSettings, setImportingSettings] = useState(false);

  // Audit log state
  const [auditLogs, setAuditLogs] = useState<PlatformAuditItem[]>([]);
  const [auditLoading, setAuditLoading] = useState(false);
  const [auditError, setAuditError] = useState<string | null>(null);
  const [auditSearch, setAuditSearch] = useState('');
  const [auditActorFilter, setAuditActorFilter] = useState('all');
  const [auditActionFilter, setAuditActionFilter] = useState('all');
  const [auditTargetFilter, setAuditTargetFilter] = useState('all');
  const [auditFromDate, setAuditFromDate] = useState('');
  const [auditToDate, setAuditToDate] = useState('');

  // Live session uptime & slow query counter (> 600ms real reads)
  const mountedAtRef = useRef<number>(Date.now());
  const [uptimeSec, setUptimeSec] = useState(0);
  const [slowQueryCount, setSlowQueryCount] = useState(0);
  const [maxSlowMs, setMaxSlowMs] = useState(0);

  useEffect(() => {
    const id = window.setInterval(() => {
      setUptimeSec(Math.max(0, Math.floor((Date.now() - mountedAtRef.current) / 1000)));
    }, 1000);
    return () => window.clearInterval(id);
  }, []);

  const envLabel = IS_TEST_ENV
    ? bn
      ? 'TEST (প্রিভিউ)'
      : 'TEST (Preview)'
    : APP_ENV === 'production'
      ? 'LIVE (Production)'
      : APP_ENV.toUpperCase();

  const loadHealth = async () => {
    setHealthLoading(true);
    setHealthError(null);
    try {
      const res = await fetchExtendedSystemHealth(envLabel);
      setInfo(res);
      if (res.initialPingMs !== null && res.initialPingMs > 600) {
        setSlowQueryCount((c) => c + 1);
        setMaxSlowMs((m) => Math.max(m, res.initialPingMs || 0));
      }
    } catch {
      setHealthError(
        bn ? 'সিস্টেম তথ্য লোড করা যায়নি।' : 'Could not load system diagnostics.'
      );
    } finally {
      setHealthLoading(false);
    }
  };

  const loadControls = async () => {
    setControlsLoading(true);
    try {
      const cfg = await fetchSystemConfigAdmin();
      setSysConfig(cfg);
      setMaintDraftMsg(cfg.maintenanceMessage);
    } catch {
      showToast(
        bn ? 'সিস্টেম কনফিগ লোড করা যায়নি।' : 'Failed to load system controls.',
        'error'
      );
    } finally {
      setControlsLoading(false);
    }
  };

  const loadErrors = async () => {
    setErrorsLoading(true);
    try {
      const list = await fetchClientErrorLogs(120);
      setErrorLogs(list);
    } catch {
      showToast(
        bn ? 'এরর লগ লোড করা যায়নি।' : 'Could not load client error logs.',
        'error'
      );
    } finally {
      setErrorsLoading(false);
    }
  };

  const loadAudit = async () => {
    if (!isSuper) return;
    setAuditLoading(true);
    setAuditError(null);
    try {
      const list = await fetchPlatformAuditLogs(250);
      setAuditLogs(list);
    } catch (err) {
      setAuditError(
        getSafeUiErrorMessage(
          err,
          bn ? 'অডিট লগ লোড করা যায়নি।' : 'Could not load audit logs.'
        )
      );
    } finally {
      setAuditLoading(false);
    }
  };

  useEffect(() => {
    void loadHealth();
    void loadControls();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (subTab === 'errors') void loadErrors();
    if (subTab === 'audit' && isSuper) void loadAudit();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [subTab]);

  const handleRunLatency = async () => {
    setTestingLatency(true);
    try {
      const res = await runFirestoreLatencyTest();
      setLatency(res);
      if (res.ok) {
        const slowSamples = res.samplesMs.filter((ms) => ms > 600);
        if (slowSamples.length > 0) {
          setSlowQueryCount((c) => c + slowSamples.length);
          setMaxSlowMs((m) => Math.max(m, ...slowSamples));
        }
        showToast(
          bn ? `গড় রিড ল্যাটেন্সি: ${res.avgMs} ms` : `Avg read latency: ${res.avgMs} ms`,
          'success'
        );
      } else {
        showToast(
          bn ? 'ল্যাটেন্সি টেস্ট ব্যর্থ হয়েছে।' : 'Latency test failed.',
          'error'
        );
      }
    } finally {
      setTestingLatency(false);
    }
  };

  const handleConfirmFlagToggle = async () => {
    if (!pendingFlagConfirm || !sysConfig) return;
    setSavingControl(true);
    try {
      const nextFlags = {
        ...sysConfig.flags,
        [pendingFlagConfirm.key]: pendingFlagConfirm.nextVal,
      };
      const saved = await saveSystemConfigAdmin({
        maintenanceMode: sysConfig.maintenanceMode,
        maintenanceMessage: sysConfig.maintenanceMessage,
        flags: nextFlags,
        actorEmail,
        reason: `Feature flag ${pendingFlagConfirm.key} -> ${pendingFlagConfirm.nextVal ? 'ON' : 'OFF'}`,
      });
      setSysConfig(saved);
      setPendingFlagConfirm(null);
      showToast(
        bn
          ? `${pendingFlagConfirm.key} ফিচারটি ${pendingFlagConfirm.nextVal ? 'চালু' : 'বন্ধ'} করা হয়েছে।`
          : `Feature "${pendingFlagConfirm.key}" turned ${pendingFlagConfirm.nextVal ? 'ON' : 'OFF'}.`,
        'success'
      );
    } catch (err) {
      showToast(
        getSafeUiErrorMessage(
          err,
          bn ? 'ফিচার ফ্ল্যাগ সংরক্ষণ করা যায়নি।' : 'Failed to update feature flag.'
        ),
        'error'
      );
    } finally {
      setSavingControl(false);
    }
  };

  const handleConfirmMaintenance = async (reasonText?: string) => {
    if (pendingMaintConfirm === null || !sysConfig) return;
    setSavingControl(true);
    try {
      const saved = await saveSystemConfigAdmin({
        maintenanceMode: pendingMaintConfirm,
        maintenanceMessage: maintDraftMsg,
        flags: sysConfig.flags,
        actorEmail,
        reason:
          reasonText?.trim() ||
          `Maintenance mode -> ${pendingMaintConfirm ? 'ON' : 'OFF'}`,
      });
      setSysConfig(saved);
      setMaintDraftMsg(saved.maintenanceMessage);
      setPendingMaintConfirm(null);
      showToast(
        pendingMaintConfirm
          ? bn
            ? 'মেইনটেন্যান্স মোড চালু হয়েছে।'
            : 'Maintenance mode enabled.'
          : bn
            ? 'মেইনটেন্যান্স মোড বন্ধ করা হয়েছে।'
            : 'Maintenance mode disabled.',
        'success'
      );
    } catch (err) {
      showToast(
        getSafeUiErrorMessage(
          err,
          bn ? 'মেইনটেন্যান্স মোড আপডেট করা যায়নি।' : 'Failed to update maintenance mode.'
        ),
        'error'
      );
    } finally {
      setSavingControl(false);
    }
  };

  const handleToggleErrorResolved = async (item: ClientErrorLogItem) => {
    setErrorBusyId(item.id);
    try {
      await setClientErrorResolved({
        id: item.id,
        resolved: !item.resolved,
        actorEmail,
      });
      setErrorLogs((prev) =>
        prev.map((x) => (x.id === item.id ? { ...x, resolved: !item.resolved } : x))
      );
      showToast(
        !item.resolved
          ? bn
            ? 'এরর সমাধান হিসেবে চিহ্নিত হয়েছে।'
            : 'Marked as resolved.'
          : bn
            ? 'এরর আবার খোলা হয়েছে।'
            : 'Error reopened.',
        'success'
      );
    } catch (err) {
      showToast(
        getSafeUiErrorMessage(err, bn ? 'আপডেট করা যায়নি।' : 'Update failed.'),
        'error'
      );
    } finally {
      setErrorBusyId(null);
    }
  };

  const handleConfirmDeleteError = async () => {
    if (!deleteConfirmErr) return;
    setErrorBusyId(deleteConfirmErr.id);
    try {
      await deleteClientErrorLog({ id: deleteConfirmErr.id, actorEmail });
      setErrorLogs((prev) => prev.filter((x) => x.id !== deleteConfirmErr.id));
      setDeleteConfirmErr(null);
      showToast(bn ? 'এরর লগ মুছে ফেলা হয়েছে।' : 'Error log deleted.', 'success');
    } catch (err) {
      showToast(
        getSafeUiErrorMessage(err, bn ? 'মুছে ফেলা যায়নি।' : 'Delete failed.'),
        'error'
      );
    } finally {
      setErrorBusyId(null);
    }
  };

  const handleExportBackup = async () => {
    setExportingBackup(true);
    try {
      const res = await exportPlatformBackupJson(actorEmail);
      const fileName = `mess-manager-backup-${getTodayDhakaYMD()}.json`;
      downloadTextFile(res.jsonText, fileName, 'application/json;charset=utf-8');
      showToast(
        bn
          ? `ব্যাকআপ ডাউনলোড হয়েছে (${res.usersCount} ইউজার, ${res.messesCount} মেস)।`
          : `Backup downloaded (${res.usersCount} users, ${res.messesCount} messes).`,
        'success'
      );
    } catch (err) {
      showToast(
        getSafeUiErrorMessage(
          err,
          bn ? 'ব্যাকআপ তৈরি করা যায়নি।' : 'Backup export failed.'
        ),
        'error'
      );
    } finally {
      setExportingBackup(false);
    }
  };

  const handleSelectBackupFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    setImportError(null);
    setImportCandidate(null);
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      const parsed = parseAndValidateBackupJson(text);
      if (!parsed.ok) {
        setImportError(bn ? parsed.errorBn : parsed.errorEn);
        return;
      }
      setImportCandidate({
        fileName: file.name,
        payload: parsed.payload,
        preview: parsed.preview,
      });
    } catch {
      setImportError(bn ? 'ফাইল পড়া যায়নি।' : 'Could not read selected file.');
    } finally {
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const handleConfirmImport = async () => {
    if (!importCandidate) return;
    setImportingSettings(true);
    try {
      const res = await applySafeSettingsImport({
        payload: importCandidate.payload,
        actorEmail,
      });
      setImportCandidate(null);
      setImportConfirmOpen(false);
      await loadControls();
      showToast(
        res.appliedKeys.length > 0
          ? bn
            ? `রিস্টোর সম্পন্ন: ${res.appliedKeys.join(', ')}`
            : `Restored settings: ${res.appliedKeys.join(', ')}`
          : bn
            ? 'ইমপোর্ট প্রিভিউ নিশ্চিত হয়েছে (কোনো সেটিং পরিবর্তন হয়নি)।'
            : 'Import confirmed (no settings keys updated).',
        'success'
      );
    } catch (err) {
      showToast(
        getSafeUiErrorMessage(
          err,
          bn ? 'সেটিংস রিস্টোর করা যায়নি।' : 'Failed to restore settings.'
        ),
        'error'
      );
    } finally {
      setImportingSettings(false);
    }
  };

  const filteredErrors = useMemo(() => {
    const q = errorSearch.trim().toLowerCase();
    return errorLogs.filter((item) => {
      if (errorFilter === 'open' && item.resolved) return false;
      if (errorFilter === 'resolved' && !item.resolved) return false;
      if (!q) return true;
      return (
        item.message.toLowerCase().includes(q) ||
        item.route.toLowerCase().includes(q) ||
        item.source.toLowerCase().includes(q)
      );
    });
  }, [errorLogs, errorFilter, errorSearch]);

  const auditActors = useMemo(
    () => Array.from(new Set(auditLogs.map((l) => l.actorEmail).filter(Boolean))).sort(),
    [auditLogs]
  );
  const auditActions = useMemo(
    () => Array.from(new Set(auditLogs.map((l) => l.action))).sort(),
    [auditLogs]
  );
  const auditTargets = useMemo(
    () => Array.from(new Set(auditLogs.map((l) => l.targetType))).sort(),
    [auditLogs]
  );

  const filteredAudit = useMemo(() => {
    const q = auditSearch.trim().toLowerCase();
    const fromMs = auditFromDate ? new Date(`${auditFromDate}T00:00:00+06:00`).getTime() : null;
    const toMs = auditToDate ? new Date(`${auditToDate}T23:59:59+06:00`).getTime() : null;
    return auditLogs.filter((l) => {
      if (auditActorFilter !== 'all' && l.actorEmail !== auditActorFilter) return false;
      if (auditActionFilter !== 'all' && l.action !== auditActionFilter) return false;
      if (auditTargetFilter !== 'all' && l.targetType !== auditTargetFilter) return false;
      if (fromMs !== null && (!l.atMs || l.atMs < fromMs)) return false;
      if (toMs !== null && (!l.atMs || l.atMs > toMs)) return false;
      if (!q) return true;
      return (
        l.actorEmail.toLowerCase().includes(q) ||
        l.action.toLowerCase().includes(q) ||
        (l.targetId ?? '').toLowerCase().includes(q) ||
        (l.reason ?? '').toLowerCase().includes(q) ||
        (l.details ?? '').toLowerCase().includes(q)
      );
    });
  }, [auditLogs, auditSearch, auditActorFilter, auditActionFilter, auditTargetFilter, auditFromDate, auditToDate]);

  const handleExportAuditCsv = () => {
    if (filteredAudit.length === 0) return;
    const csv = buildAuditCsv(filteredAudit);
    downloadTextFile(
      csv,
      `mess-manager-audit-${getTodayDhakaYMD()}.csv`,
      'text/csv;charset=utf-8'
    );
    showToast(
      bn
        ? `${filteredAudit.length}টি অডিট এন্ট্রি CSV ডাউনলোড হয়েছে।`
        : `Exported ${filteredAudit.length} audit entries to CSV.`,
      'success'
    );
  };

  const handleExportAuditJson = () => {
    if (filteredAudit.length === 0) return;
    downloadTextFile(
      JSON.stringify(
        {
          exportedAt: new Date().toISOString(),
          count: filteredAudit.length,
          entries: filteredAudit,
        },
        null,
        2
      ),
      `mess-manager-audit-${getTodayDhakaYMD()}.json`,
      'application/json;charset=utf-8'
    );
    showToast(
      bn
        ? `${filteredAudit.length}টি অডিট এন্ট্রি JSON ডাউনলোড হয়েছে।`
        : `Exported ${filteredAudit.length} audit entries to JSON.`,
      'success'
    );
  };

  const formattedUptime = useMemo(() => {
    const hrs = Math.floor(uptimeSec / 3600);
    const mins = Math.floor((uptimeSec % 3600) / 60);
    const secs = uptimeSec % 60;
    const pad = (n: number) => String(n).padStart(2, '0');
    return `${pad(hrs)}:${pad(mins)}:${pad(secs)}`;
  }, [uptimeSec]);

  const naLabel = bn ? 'তথ্য নেই' : 'Not available';
  const tabs: Array<{ id: SystemSubTab; bn: string; en: string; Icon: React.ComponentType<{ className?: string }> }> = [
    { id: 'health', bn: 'স্বাস্থ্য', en: 'Health', Icon: Activity },
    { id: 'errors', bn: 'এরর লগ', en: 'Errors', Icon: Bug },
    { id: 'controls', bn: 'ফ্ল্যাগ ও মোড', en: 'Controls', Icon: Power },
    { id: 'backup', bn: 'ব্যাকআপ', en: 'Backup', Icon: FileJson },
    { id: 'audit', bn: 'অডিট লগ', en: 'Audit', Icon: ScrollText },
  ];

  const handleRefreshActive = () => {
    if (subTab === 'health') void loadHealth();
    else if (subTab === 'errors') void loadErrors();
    else if (subTab === 'controls') void loadControls();
    else if (subTab === 'audit' && isSuper) void loadAudit();
    else void loadHealth();
  };

  const latencyGrade = latency?.ok ? classifyLatency(latency.avgMs) : null;

  return (
    <div className="space-y-5">
      <AdminPageHeader
        title={
          subTab === 'audit'
            ? bn ? 'অডিট লগ' : 'Audit Log'
            : subTab === 'backup'
              ? bn ? 'ব্যাকআপ' : 'Backup'
              : subTab === 'controls'
                ? bn ? 'ফিচার ফ্ল্যাগ' : 'Feature Flags'
                : subTab === 'errors'
                  ? bn ? 'এরর লগ' : 'Error Log'
                  : bn ? 'হেলথ' : 'Health'
        }
        subtitle={
          subTab === 'audit'
            ? bn
              ? 'অ্যাডমিন ও সিস্টেমের প্রতিটি অ্যাকশন ফিল্টার ও এক্সপোর্ট করুন'
              : 'Filter and export every admin and system action'
            : subTab === 'backup'
              ? bn
                ? 'সিকিউরিটি-সেফ JSON ব্যাকআপ এক্সপোর্ট ও রিস্টোর প্রিভিউ'
                : 'Export secret-free JSON backups and preview restores safely'
              : subTab === 'controls'
                ? bn
                  ? 'ফিড, প্রোমো, ব্রডকাস্ট ও রেজিস্ট্রেশন ফ্ল্যাগ সাথে সাথে নিয়ন্ত্রণ করুন'
                  : 'Toggle feed, promo, broadcast, and registration flags live'
                : subTab === 'errors'
                  ? bn
                    ? 'ক্লায়েন্ট এরর লগ পর্যালোচনা ও সমাধান চিহ্নিত করুন'
                    : 'Inspect and resolve recorded client errors'
                  : bn
                    ? 'Firestore, রুলস, লেটেন্সি, আপটাইম ও স্টোরেজ স্বাস্থ্য পরীক্ষা'
                    : 'Inspect Firestore health, rules version, latency, uptime & storage'
        }
        actions={
          <button
            type="button"
            onClick={handleRefreshActive}
            disabled={healthLoading || errorsLoading || controlsLoading || auditLoading}
            className="min-h-[44px] sm:min-h-[40px] px-4 rounded-xl bg-white dark:bg-[#13201A] hover:bg-[#EAF4EE] dark:hover:bg-[#1B2C24] border border-[#DCE4DE] dark:border-[#24382F] text-sm font-bold text-[#14201A] dark:text-[#EAF2ED] inline-flex items-center justify-center gap-2 whitespace-nowrap cursor-pointer disabled:opacity-60"
          >
            <RefreshCw
              className={`w-4 h-4 text-[#0B5D3B] dark:text-[#6EE7B7] ${
                healthLoading || errorsLoading || controlsLoading || auditLoading
                  ? 'animate-spin'
                  : ''
              }`}
            />
            <span>{bn ? 'রিফ্রেশ' : 'Refresh'}</span>
          </button>
        }
      />

      {/* Sub-tab navigation */}
      <div className="flex items-center gap-2 overflow-x-auto pb-1">
        {tabs.map(({ id, bn: lblBn, en: lblEn, Icon }) => {
          const active = subTab === id;
          return (
            <button
              key={id}
              type="button"
              onClick={() => setSubTab(id)}
              className={`min-h-[42px] px-3.5 rounded-xl border text-xs sm:text-sm font-bold inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
                active
                  ? 'border-[#0B5D3B] bg-[#0B5D3B] text-white'
                  : 'border-[#DCE4DE] dark:border-[#24382F] bg-white dark:bg-[#13201A] text-[#14201A] dark:text-[#EAF2ED] hover:bg-[#F7F8F5] dark:hover:bg-[#1E2E26]'
              }`}
            >
              <Icon className="w-4 h-4 shrink-0" />
              <span>{bn ? lblBn : lblEn}</span>
            </button>
          );
        })}
      </div>

      {/* =================================================================== */}
      {/* TAB 1: HEALTH GRID & LIVE LATENCY TEST                              */}
      {/* =================================================================== */}
      {subTab === 'health' && (
        <div className="space-y-4">
          {healthError && (
            <div className="rounded-xl bg-[#FEF2F2] dark:bg-[#3A1616]/50 border border-[#DC2626]/25 p-3.5 text-sm font-semibold text-[#B42318] dark:text-[#FCA5A5] flex items-center gap-2">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>{healthError}</span>
            </div>
          )}

          {/* Live Read Latency Test Panel */}
          <div className="rounded-2xl border border-[#DCE4DE] dark:border-[#24382F] bg-white dark:bg-[#13201A] p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="space-y-1 min-w-0">
              <div className="flex items-center gap-2">
                <Gauge className="w-5 h-5 text-[#0B5D3B] dark:text-[#6EE7B7]" />
                <h2 className="text-sm sm:text-base font-extrabold text-[#14201A] dark:text-[#EAF2ED]">
                  {bn ? 'Firestore রিড ল্যাটেন্সি টেস্ট' : 'Firestore Read Latency Test'}
                </h2>
              </div>
              {latency ? (
                latency.ok ? (
                  <div className="text-xs text-[#5B6B62] dark:text-[#9BB0A4] tabular-nums flex flex-wrap items-center gap-x-3 gap-y-1">
                    <span
                      className={`font-extrabold ${
                        latencyGrade === 'fast'
                          ? 'text-[#0B5D3B] dark:text-[#6EE7B7]'
                          : latencyGrade === 'normal'
                            ? 'text-[#A16207] dark:text-[#FDE047]'
                            : 'text-[#B42318] dark:text-[#FCA5A5]'
                      }`}
                    >
                      {bn ? `গড়: ${latency.avgMs} ms` : `Avg: ${latency.avgMs} ms`}
                    </span>
                    <span>Min: {latency.minMs} ms</span>
                    <span>Max: {latency.maxMs} ms</span>
                    <span>
                      {bn ? 'স্যাম্পল:' : 'Samples:'} [{latency.samplesMs.join(', ')}] ms
                    </span>
                    <span>· {formatDhakaTime(latency.testedAtMs)}</span>
                  </div>
                ) : (
                  <p className="text-xs font-semibold text-[#B42318] dark:text-[#FCA5A5]">
                    {bn ? 'পিং ব্যর্থ হয়েছে — সংযোগ পরীক্ষা করুন।' : 'Ping failed — check connection.'}
                  </p>
                )
              ) : (
                <p className="text-xs text-[#5B6B62] dark:text-[#9BB0A4]">
                  {bn
                    ? 'সার্ভার থেকে ৩টি রিয়েল রিড চালিয়ে প্রকৃত রেসপন্স টাইম পরিমাপ করুন।'
                    : 'Runs 3 live server reads to measure real round-trip latency.'}
                </p>
              )}
            </div>
            <button
              type="button"
              onClick={() => void handleRunLatency()}
              disabled={testingLatency}
              className="min-h-[44px] px-4 rounded-xl bg-[#0B5D3B] hover:bg-[#063D27] text-white text-sm font-bold inline-flex items-center justify-center gap-2 whitespace-nowrap cursor-pointer disabled:opacity-60"
            >
              {testingLatency ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <Gauge className="w-4 h-4" />
              )}
              <span>{bn ? 'ল্যাটেন্সি টেস্ট চালান' : 'Run Latency Test'}</span>
            </button>
          </div>

          {healthLoading && !info ? (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
              {Array.from({ length: 8 }).map((_, i) => (
                <div
                  key={i}
                  className="h-28 rounded-2xl bg-white dark:bg-[#13201A] border border-[#DCE4DE] dark:border-[#24382F] animate-pulse"
                />
              ))}
            </div>
          ) : info ? (
            <>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                {/* 1. Firestore Connection */}
                <div className="rounded-2xl bg-white dark:bg-[#13201A] border border-[#DCE4DE] dark:border-[#24382F] p-4 space-y-1.5">
                  <div className="flex items-center justify-between text-xs font-semibold text-[#5B6B62] dark:text-[#9BB0A4]">
                    <span>{bn ? 'Firestore সংযোগ' : 'Firestore'}</span>
                    <Database className="w-4 h-4 text-[#0B5D3B] dark:text-[#6EE7B7]" />
                  </div>
                  <div className="flex items-center gap-1.5 text-lg font-extrabold">
                    {info.firestoreConnected ? (
                      <>
                        <CheckCircle2 className="w-5 h-5 text-[#0B5D3B] dark:text-[#6EE7B7]" />
                        <span className="text-[#0B5D3B] dark:text-[#6EE7B7]">
                          {bn ? 'সংযুক্ত' : 'Connected'}
                        </span>
                      </>
                    ) : (
                      <>
                        <XCircle className="w-5 h-5 text-[#DC2626]" />
                        <span className="text-[#DC2626]">{bn ? 'বিচ্ছিন্ন' : 'Offline'}</span>
                      </>
                    )}
                  </div>
                  <div className="text-xs text-[#5B6B62] dark:text-[#9BB0A4] tabular-nums">
                    {info.initialPingMs !== null
                      ? bn
                        ? `সর্বশেষ পিং: ${info.initialPingMs} ms`
                        : `Initial ping: ${info.initialPingMs} ms`
                      : naLabel}
                  </div>
                </div>

                {/* 2. Auth Users */}
                <div className="rounded-2xl bg-white dark:bg-[#13201A] border border-[#DCE4DE] dark:border-[#24382F] p-4 space-y-1.5">
                  <div className="flex items-center justify-between text-xs font-semibold text-[#5B6B62] dark:text-[#9BB0A4]">
                    <span>{bn ? 'নিবন্ধিত ইউজার' : 'Registered Users'}</span>
                    <Users className="w-4 h-4 text-[#0B5D3B] dark:text-[#6EE7B7]" />
                  </div>
                  <div className="text-2xl font-extrabold text-[#14201A] dark:text-[#EAF2ED] tabular-nums">
                    {info.usersCount === null ? naLabel : info.usersCount.toLocaleString('en-US')}
                  </div>
                  <div className="text-xs text-[#5B6B62] dark:text-[#9BB0A4] tabular-nums">
                    {info.messesCount === null
                      ? naLabel
                      : bn
                        ? `মোট মেস: ${info.messesCount}`
                        : `Total messes: ${info.messesCount}`}
                  </div>
                </div>

                {/* 3. Storage Usage */}
                <div className="rounded-2xl bg-white dark:bg-[#13201A] border border-[#DCE4DE] dark:border-[#24382F] p-4 space-y-1.5">
                  <div className="flex items-center justify-between text-xs font-semibold text-[#5B6B62] dark:text-[#9BB0A4]">
                    <span>{bn ? 'স্টোরেজ (ব্রাউজার)' : 'Storage Estimate'}</span>
                    <HardDrive className="w-4 h-4 text-[#0B5D3B] dark:text-[#6EE7B7]" />
                  </div>
                  <div className="text-xl font-extrabold text-[#14201A] dark:text-[#EAF2ED] tabular-nums">
                    {formatBytes(info.storageUsedBytes) ?? naLabel}
                  </div>
                  <div className="text-xs text-[#5B6B62] dark:text-[#9BB0A4]">
                    {formatBytes(info.storageQuotaBytes)
                      ? `${bn ? 'কোটা:' : 'Quota:'} ${formatBytes(info.storageQuotaBytes)}`
                      : bn
                        ? 'ক্লাউড কোটা Firebase কনসোলে'
                        : 'Cloud quota in Firebase Console'}
                  </div>
                </div>

                {/* 4. App Version & Environment */}
                <div className="rounded-2xl bg-white dark:bg-[#13201A] border border-[#DCE4DE] dark:border-[#24382F] p-4 space-y-1.5">
                  <div className="flex items-center justify-between text-xs font-semibold text-[#5B6B62] dark:text-[#9BB0A4]">
                    <span>{bn ? 'ভার্সন ও পরিবেশ' : 'Version & Env'}</span>
                    <Server className="w-4 h-4 text-[#F97316]" />
                  </div>
                  <div className="text-2xl font-extrabold text-[#14201A] dark:text-[#EAF2ED] tabular-nums">
                    v{info.appVersion}
                  </div>
                  <div
                    className={`text-xs font-bold ${
                      info.isTestEnv
                        ? 'text-[#C2410C] dark:text-[#FDBA74]'
                        : 'text-[#0B5D3B] dark:text-[#6EE7B7]'
                    }`}
                  >
                    {info.environment}
                  </div>
                </div>

                {/* 5. Last Deploy Info (honest unavailable if no build env) */}
                <div className="rounded-2xl bg-white dark:bg-[#13201A] border border-[#DCE4DE] dark:border-[#24382F] p-4 space-y-1.5">
                  <div className="flex items-center justify-between text-xs font-semibold text-[#5B6B62] dark:text-[#9BB0A4]">
                    <span>{bn ? 'সর্বশেষ ডিপ্লয়' : 'Last Deploy Info'}</span>
                    <Server className="w-4 h-4 text-[#5B6B62]" />
                  </div>
                  <div className="text-base font-extrabold text-[#14201A] dark:text-[#EAF2ED] tabular-nums">
                    {info.deployInfo.deployedAt ?? info.deployInfo.commitSha ?? naLabel}
                  </div>
                  <div className="text-xs text-[#5B6B62] dark:text-[#9BB0A4]">
                    {info.deployInfo.deployedAt || info.deployInfo.commitSha
                      ? bn
                        ? `বিল্ড: ${info.deployInfo.commitSha ?? '—'}`
                        : `Build: ${info.deployInfo.commitSha ?? '—'}`
                      : bn
                        ? 'বিল্ড মেটাডেটা সেট করা নেই'
                        : 'No build timestamp injected'}
                  </div>
                </div>

                {/* 6. Open Error Logs */}
                <div className="rounded-2xl bg-white dark:bg-[#13201A] border border-[#DCE4DE] dark:border-[#24382F] p-4 space-y-1.5">
                  <div className="flex items-center justify-between text-xs font-semibold text-[#5B6B62] dark:text-[#9BB0A4]">
                    <span>{bn ? 'খোলা এরর লগ' : 'Open Client Errors'}</span>
                    <Bug className="w-4 h-4 text-[#F97316]" />
                  </div>
                  <div className="text-2xl font-extrabold text-[#14201A] dark:text-[#EAF2ED] tabular-nums">
                    {info.openErrorsCount === null ? naLabel : info.openErrorsCount}
                  </div>
                  <button
                    type="button"
                    onClick={() => setSubTab('errors')}
                    className="text-xs font-bold text-[#0B5D3B] dark:text-[#6EE7B7] hover:underline cursor-pointer"
                  >
                    {bn ? 'এরর লগ দেখুন →' : 'View errors →'}
                  </button>
                </div>

                {/* 7. Open Moderation Reports */}
                <div className="rounded-2xl bg-white dark:bg-[#13201A] border border-[#DCE4DE] dark:border-[#24382F] p-4 space-y-1.5">
                  <div className="flex items-center justify-between text-xs font-semibold text-[#5B6B62] dark:text-[#9BB0A4]">
                    <span>{bn ? 'খোলা রিপোর্ট' : 'Open Reports'}</span>
                    <Flag className="w-4 h-4 text-[#DC2626]" />
                  </div>
                  <div className="text-2xl font-extrabold text-[#14201A] dark:text-[#EAF2ED] tabular-nums">
                    {info.openReportsCount === null ? naLabel : info.openReportsCount}
                  </div>
                  <div className="text-xs text-[#5B6B62] dark:text-[#9BB0A4]">
                    {bn ? 'মডারেশন কিউ থেকে লাইভ' : 'Live from moderation queue'}
                  </div>
                </div>

                {/* 8. Session Isolation */}
                <div className="rounded-2xl bg-white dark:bg-[#13201A] border border-[#DCE4DE] dark:border-[#24382F] p-4 space-y-1.5">
                  <div className="flex items-center justify-between text-xs font-semibold text-[#5B6B62] dark:text-[#9BB0A4]">
                    <span>{bn ? 'অ্যাডমিন সেশন' : 'Session Isolation'}</span>
                    <Lock className="w-4 h-4 text-[#0B5D3B] dark:text-[#6EE7B7]" />
                  </div>
                  <div className="text-base font-extrabold text-[#0B5D3B] dark:text-[#6EE7B7]">
                    {bn ? 'পৃথক অথ সক্রিয়' : 'Isolated Auth'}
                  </div>
                  <div className="text-xs text-[#5B6B62] dark:text-[#9BB0A4]">
                    {bn ? '১২ ঘণ্টা আইডল টাইমআউট' : '12h idle timeout active'}
                  </div>
                </div>
              </div>

              {/* Rules Version, Slow Query Tracker & Live Session Uptime */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div className="rounded-2xl bg-white dark:bg-[#13201A] border border-[#DCE4DE] dark:border-[#24382F] p-4 space-y-1">
                  <div className="flex items-center justify-between text-xs font-semibold text-[#5B6B62] dark:text-[#9BB0A4]">
                    <span>{bn ? 'Firestore Rules ভার্সন' : 'Firestore Rules Version'}</span>
                    <ShieldCheck className="w-4 h-4 text-[#0B5D3B] dark:text-[#6EE7B7]" />
                  </div>
                  <div className="text-lg font-extrabold text-[#14201A] dark:text-[#EAF2ED] font-mono">
                    rules_version = &apos;2&apos;
                  </div>
                  <div className="text-xs text-[#5B6B62] dark:text-[#9BB0A4]">
                    {bn ? 'কঠোর RBAC ও ফিল্ড সীমা সক্রিয়' : 'Strict RBAC & field-size caps enforced'}
                  </div>
                </div>

                <div className="rounded-2xl bg-white dark:bg-[#13201A] border border-[#DCE4DE] dark:border-[#24382F] p-4 space-y-1">
                  <div className="flex items-center justify-between text-xs font-semibold text-[#5B6B62] dark:text-[#9BB0A4]">
                    <span>{bn ? 'স্লো কোয়েরি (>600ms)' : 'Slow Queries (>600ms)'}</span>
                    <AlertTriangle
                      className={`w-4 h-4 ${
                        slowQueryCount > 0 ? 'text-[#F97316]' : 'text-[#0B5D3B] dark:text-[#6EE7B7]'
                      }`}
                    />
                  </div>
                  <div
                    className={`text-2xl font-extrabold tabular-nums ${
                      slowQueryCount > 0
                        ? 'text-[#C2410C] dark:text-[#FDBA74]'
                        : 'text-[#0B5D3B] dark:text-[#6EE7B7]'
                    }`}
                  >
                    {slowQueryCount}
                  </div>
                  <div className="text-xs text-[#5B6B62] dark:text-[#9BB0A4] tabular-nums">
                    {slowQueryCount > 0
                      ? bn
                        ? `সর্বোচ্চ: ${maxSlowMs} ms (ল্যাটেন্সি টেস্ট চালান)`
                        : `Peak: ${maxSlowMs} ms (re-run latency test)`
                      : bn
                        ? 'এই সেশনে সব রিড দ্রুত'
                        : 'All measured reads fast this session'}
                  </div>
                </div>

                <div className="rounded-2xl bg-white dark:bg-[#13201A] border border-[#DCE4DE] dark:border-[#24382F] p-4 space-y-1">
                  <div className="flex items-center justify-between text-xs font-semibold text-[#5B6B62] dark:text-[#9BB0A4]">
                    <span>{bn ? 'সেশন আপটাইম' : 'Session Uptime'}</span>
                    <Activity className="w-4 h-4 text-[#0B5D3B] dark:text-[#6EE7B7]" />
                  </div>
                  <div className="text-2xl font-extrabold tabular-nums text-[#14201A] dark:text-[#EAF2ED]">
                    {formattedUptime}
                  </div>
                  <div className="text-xs text-[#5B6B62] dark:text-[#9BB0A4]">
                    {info.firestoreConnected
                      ? bn
                        ? 'লাইভ সংযোগ স্থিতিশীল'
                        : 'Live connection healthy'
                      : bn
                        ? 'সংযোগ যাচাই প্রয়োজন'
                        : 'Check network connection'}
                  </div>
                </div>
              </div>

              <section className="rounded-2xl bg-[#063D27] text-white p-5 space-y-3">
                <div className="flex items-center gap-2">
                  <Lock className="w-4 h-4 text-[#FDBA74] shrink-0" />
                  <h2 className="text-base font-bold">
                    {bn
                      ? 'অ্যাডমিন গোপনীয়তা সীমা (সক্রিয়)'
                      : 'Admin Privacy Boundaries (Enforced)'}
                  </h2>
                </div>
                <ul className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-xs text-white/90">
                  {[
                    bn
                      ? 'সদস্যের হিসাব/মিল/বাজার পড়া বা বদলানো যায় না'
                      : 'Cannot read or edit member hisab/meals/bazar',
                    bn
                      ? 'মেস চ্যাট ও ১:১ এনকোয়ারি চ্যাট পড়া যায় না'
                      : 'Cannot read mess chat or 1:1 enquiry chat',
                    bn
                      ? 'ফোন নম্বর ও পূর্ণ ঠিকানা মাস্ক/গোপন রাখা হয়'
                      : 'Phone numbers and exact addresses stay hidden',
                    bn
                      ? 'প্রতিটি অ্যাডমিন কাজ অডিট লগে সংরক্ষিত হয়'
                      : 'Every admin action is recorded in the audit log',
                  ].map((item) => (
                    <li key={item} className="flex items-start gap-2">
                      <ShieldCheck className="w-4 h-4 text-emerald-300 shrink-0 mt-0.5" />
                      <span>{item}</span>
                    </li>
                  ))}
                </ul>
              </section>
            </>
          ) : null}
        </div>
      )}

      {/* =================================================================== */}
      {/* TAB 2: CLIENT ERROR LOG VIEWER                                      */}
      {/* =================================================================== */}
      {subTab === 'errors' && (
        <div className="space-y-4">
          <div className="flex flex-col sm:flex-row gap-3">
            <div className="relative flex-1">
              <Search className="w-4 h-4 text-[#5B6B62] absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={errorSearch}
                onChange={(e) => setErrorSearch(e.target.value)}
                placeholder={bn ? 'এরর মেসেজ বা রুট খুঁজুন...' : 'Search message, route, or source...'}
                className="w-full min-h-[44px] pl-9 pr-3 rounded-xl border border-[#DCE4DE] dark:border-[#24382F] bg-white dark:bg-[#13201A] text-sm text-[#14201A] dark:text-[#EAF2ED]"
              />
            </div>
            <div className="flex items-center gap-2 overflow-x-auto">
              {(['all', 'open', 'resolved'] as const).map((f) => (
                <button
                  key={f}
                  type="button"
                  onClick={() => setErrorFilter(f)}
                  className={`min-h-[42px] px-3.5 rounded-xl border text-xs font-bold whitespace-nowrap cursor-pointer ${
                    errorFilter === f
                      ? 'border-[#0B5D3B] bg-[#0B5D3B] text-white'
                      : 'border-[#DCE4DE] dark:border-[#24382F] bg-white dark:bg-[#13201A] text-[#14201A] dark:text-[#EAF2ED]'
                  }`}
                >
                  {f === 'all'
                    ? bn
                      ? 'সব'
                      : 'All'
                    : f === 'open'
                      ? bn
                        ? 'খোলা'
                        : 'Open'
                      : bn
                        ? 'সমাধান'
                        : 'Resolved'}
                </button>
              ))}
            </div>
          </div>

          {errorsLoading ? (
            <div className="space-y-3">
              {[1, 2, 3].map((k) => (
                <div
                  key={k}
                  className="h-24 rounded-2xl bg-white dark:bg-[#13201A] border border-[#DCE4DE] dark:border-[#24382F] animate-pulse"
                />
              ))}
            </div>
          ) : filteredErrors.length === 0 ? (
            <div className="rounded-2xl border border-[#DCE4DE] dark:border-[#24382F] bg-white dark:bg-[#13201A] px-6 py-12 text-center space-y-2">
              <CheckCircle2 className="w-8 h-8 text-[#0B5D3B] dark:text-[#6EE7B7] mx-auto" />
              <div className="text-sm font-bold text-[#14201A] dark:text-[#EAF2ED]">
                {bn ? 'কোনো ক্লায়েন্ট এরর পাওয়া যায়নি' : 'No client errors recorded'}
              </div>
              <p className="text-xs text-[#5B6B62] dark:text-[#9BB0A4]">
                {bn
                  ? 'রানটাইম ক্র্যাশ বা আনহ্যান্ডেলড এরর ঘটলে এখানে স্বয়ংক্রিয়ভাবে তালিকাভুক্ত হবে।'
                  : 'Uncaught runtime errors and crashes are captured here automatically.'}
              </p>
            </div>
          ) : (
            <div className="space-y-3">
              {filteredErrors.map((err) => {
                const expanded = expandedErrorId === err.id;
                const busy = errorBusyId === err.id;
                return (
                  <div
                    key={err.id}
                    className="rounded-2xl border border-[#DCE4DE] dark:border-[#24382F] bg-white dark:bg-[#13201A] p-4 space-y-2.5"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-2">
                        <span
                          className={`rounded-lg px-2 py-0.5 text-[11px] font-bold ${
                            err.resolved
                              ? 'bg-[#EAF4EE] text-[#0B5D3B] dark:bg-[#0B5D3B]/30 dark:text-[#6EE7B7]'
                              : 'bg-[#FEF2F2] text-[#B42318] dark:bg-[#3A1616]/60 dark:text-[#FCA5A5]'
                          }`}
                        >
                          {err.resolved
                            ? bn
                              ? 'সমাধান হয়েছে'
                              : 'Resolved'
                            : bn
                              ? 'খোলা'
                              : 'Open'}
                        </span>
                        <span className="rounded-lg bg-[#F7F8F5] dark:bg-[#1E2E26] px-2 py-0.5 text-[11px] font-mono text-[#5B6B62] dark:text-[#9BB0A4]">
                          {err.source}
                        </span>
                        <span className="text-[11px] font-mono text-[#0B5D3B] dark:text-[#6EE7B7]">
                          {err.route}
                        </span>
                      </div>
                      <span className="text-[11px] text-[#5B6B62] dark:text-[#9BB0A4] tabular-nums">
                        {formatDhakaTime(err.createdAtMs)}
                      </span>
                    </div>

                    <div className="text-sm font-bold text-[#14201A] dark:text-[#EAF2ED] break-words">
                      {err.message}
                    </div>

                    {expanded && err.stack && (
                      <pre className="rounded-xl bg-[#0D1612] text-[#D1FAE5] p-3 text-[11px] overflow-x-auto max-h-48 whitespace-pre-wrap">
                        {err.stack}
                      </pre>
                    )}

                    <div className="flex flex-wrap items-center gap-2 pt-1">
                      {err.stack && (
                        <button
                          type="button"
                          onClick={() => setExpandedErrorId(expanded ? null : err.id)}
                          className="min-h-[38px] px-3 rounded-xl border border-[#DCE4DE] dark:border-[#24382F] text-xs font-bold text-[#14201A] dark:text-[#EAF2ED] inline-flex items-center gap-1 whitespace-nowrap cursor-pointer"
                        >
                          {expanded ? (
                            <ChevronUp className="w-3.5 h-3.5" />
                          ) : (
                            <ChevronDown className="w-3.5 h-3.5" />
                          )}
                          <span>{expanded ? (bn ? 'স্ট্যাক লুকান' : 'Hide stack') : bn ? 'স্ট্যাক দেখুন' : 'View stack'}</span>
                        </button>
                      )}
                      {canEdit && (
                        <>
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => void handleToggleErrorResolved(err)}
                            className="min-h-[38px] px-3 rounded-xl bg-[#EAF4EE] dark:bg-[#0B5D3B]/30 text-[#0B5D3B] dark:text-[#6EE7B7] text-xs font-bold inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer disabled:opacity-60"
                          >
                            {busy ? (
                              <Loader2 className="w-3.5 h-3.5 animate-spin" />
                            ) : (
                              <CheckCircle2 className="w-3.5 h-3.5" />
                            )}
                            <span>
                              {err.resolved
                                ? bn
                                  ? 'আবার খুলুন'
                                  : 'Reopen'
                                : bn
                                  ? 'সমাধান চিহ্নিত করুন'
                                  : 'Mark Resolved'}
                            </span>
                          </button>
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => setDeleteConfirmErr(err)}
                            className="min-h-[38px] px-3 rounded-xl border border-[#F3C6C6] dark:border-[#7F1D1D] text-[#B42318] dark:text-[#FCA5A5] text-xs font-bold inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer disabled:opacity-60"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                            <span>{bn ? 'মুছুন' : 'Delete'}</span>
                          </button>
                        </>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* =================================================================== */}
      {/* TAB 3: FEATURE FLAGS & MAINTENANCE MODE                             */}
      {/* =================================================================== */}
      {subTab === 'controls' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
          {/* Feature Flags */}
          <section className="lg:col-span-7 rounded-2xl border border-[#DCE4DE] dark:border-[#24382F] bg-white dark:bg-[#13201A] p-5 space-y-4">
            <div className="space-y-1">
              <h2 className="text-base font-extrabold text-[#14201A] dark:text-[#EAF2ED] flex items-center gap-2">
                <Power className="w-5 h-5 text-[#0B5D3B] dark:text-[#6EE7B7]" />
                {bn ? 'ফিচার ফ্ল্যাগ (ON / OFF)' : 'Feature Flags (ON / OFF)'}
              </h2>
              <p className="text-xs text-[#5B6B62] dark:text-[#9BB0A4]">
                {bn
                  ? 'যেকোনো ফিচার বন্ধ করলে তাৎক্ষণিকভাবে ইউজার সাইড মেনু থেকে লুকিয়ে যাবে।'
                  : 'Turning a feature OFF immediately hides it from user navigation and guards its route.'}
              </p>
            </div>

            {controlsLoading || !sysConfig ? (
              <div className="space-y-3">
                {[1, 2, 3, 4].map((k) => (
                  <div key={k} className="h-16 rounded-xl bg-[#EAF0EC] dark:bg-[#1E2E26] animate-pulse" />
                ))}
              </div>
            ) : (
              <div className="divide-y divide-[#EAF0EC] dark:divide-[#24382F]">
                {FEATURE_FLAG_META.map((flag) => {
                  const enabled = sysConfig.flags[flag.key] !== false;
                  return (
                    <div
                      key={flag.key}
                      className="py-3.5 flex items-center justify-between gap-4"
                    >
                      <div className="min-w-0">
                        <div className="text-sm font-extrabold text-[#14201A] dark:text-[#EAF2ED]">
                          {bn ? flag.bn : flag.en}
                        </div>
                        <div className="text-xs text-[#5B6B62] dark:text-[#9BB0A4]">
                          {bn ? flag.descBn : flag.descEn}
                        </div>
                      </div>
                      <button
                        type="button"
                        disabled={!canEdit || savingControl}
                        onClick={() =>
                          setPendingFlagConfirm({ key: flag.key, nextVal: !enabled })
                        }
                        className={`min-h-[42px] min-w-[84px] px-3.5 rounded-xl text-xs font-extrabold whitespace-nowrap cursor-pointer transition-colors disabled:opacity-50 ${
                          enabled
                            ? 'bg-[#0B5D3B] hover:bg-[#063D27] text-white'
                            : 'bg-[#FEF2F2] hover:bg-[#FEE2E2] text-[#B42318] border border-[#F3C6C6] dark:bg-[#3A1616] dark:text-[#FCA5A5]'
                        }`}
                      >
                        {enabled ? 'ON' : 'OFF'}
                      </button>
                    </div>
                  );
                })}
              </div>
            )}
          </section>

          {/* Maintenance Mode */}
          <section className="lg:col-span-5 rounded-2xl border border-[#DCE4DE] dark:border-[#24382F] bg-white dark:bg-[#13201A] p-5 space-y-4">
            <div className="flex items-start justify-between gap-3">
              <div className="space-y-1">
                <h2 className="text-base font-extrabold text-[#14201A] dark:text-[#EAF2ED] flex items-center gap-2">
                  <Wrench className="w-5 h-5 text-[#F97316]" />
                  {bn ? 'মেইনটেন্যান্স মোড' : 'Maintenance Mode'}
                </h2>
                <p className="text-xs text-[#5B6B62] dark:text-[#9BB0A4] leading-relaxed">
                  {bn
                    ? 'চালু করলে সব ইউজার পেজে ব্যানার দেখাবে এবং সাধারণ ইউজারদের লেখা (write) বন্ধ থাকবে। অ্যাডমিন অব্যাহতিপ্রাপ্ত।'
                    : 'Displays a live banner on all user pages and pauses non-admin writes. Admins stay exempt.'}
                </p>
              </div>
              {sysConfig && (
                <span
                  className={`rounded-lg px-2.5 py-1 text-xs font-extrabold shrink-0 ${
                    sysConfig.maintenanceMode
                      ? 'bg-[#FFF7ED] text-[#C2410C] dark:bg-[#3A220E] dark:text-[#FDBA74]'
                      : 'bg-[#EAF4EE] text-[#0B5D3B] dark:bg-[#0B5D3B]/30 dark:text-[#6EE7B7]'
                  }`}
                >
                  {sysConfig.maintenanceMode ? 'ACTIVE' : 'OFF'}
                </span>
              )}
            </div>

            <div className="space-y-1.5">
              <label
                htmlFor="maint-message"
                className="block text-xs font-bold text-[#14201A] dark:text-[#EAF2ED]"
              >
                {bn ? 'ব্যানার বার্তা (ঐচ্ছিক)' : 'Banner Message (Optional)'}
              </label>
              <textarea
                id="maint-message"
                rows={3}
                maxLength={300}
                disabled={!canEdit}
                value={maintDraftMsg}
                onChange={(e) => setMaintDraftMsg(e.target.value)}
                placeholder={
                  bn
                    ? 'যেমন: সার্ভার আপগ্রেডের কাজ চলছে, ১৫ মিনিট পর আবার চেষ্টা করুন।'
                    : 'e.g. Scheduled upgrade in progress — back shortly.'
                }
                className="w-full rounded-xl border border-[#DCE4DE] dark:border-[#24382F] bg-[#F7F8F5] dark:bg-[#0D1612] p-3 text-sm text-[#14201A] dark:text-[#EAF2ED]"
              />
            </div>

            {sysConfig && (
              <button
                type="button"
                disabled={!canEdit || savingControl}
                onClick={() => setPendingMaintConfirm(!sysConfig.maintenanceMode)}
                className={`w-full min-h-[46px] px-4 rounded-xl text-sm font-extrabold inline-flex items-center justify-center gap-2 whitespace-nowrap cursor-pointer disabled:opacity-50 ${
                  sysConfig.maintenanceMode
                    ? 'bg-[#0B5D3B] hover:bg-[#063D27] text-white'
                    : 'bg-[#F97316] hover:bg-[#EA580C] text-white'
                }`}
              >
                <Wrench className="w-4 h-4" />
                <span>
                  {sysConfig.maintenanceMode
                    ? bn
                      ? 'মেইনটেন্যান্স মোড বন্ধ করুন'
                      : 'Disable Maintenance Mode'
                    : bn
                      ? 'মেইনটেন্যান্স মোড চালু করুন'
                      : 'Enable Maintenance Mode'}
                </span>
              </button>
            )}

            {sysConfig?.updatedAtMs && (
              <div className="text-[11px] text-[#5B6B62] dark:text-[#9BB0A4] tabular-nums">
                {bn ? 'সর্বশেষ আপডেট:' : 'Last updated:'} {formatDhakaTime(sysConfig.updatedAtMs)}
                {sysConfig.updatedByEmail ? ` · ${sysConfig.updatedByEmail}` : ''}
              </div>
            )}
          </section>
        </div>
      )}

      {/* =================================================================== */}
      {/* TAB 4: BACKUP EXPORT JSON & SAFE IMPORT PREVIEW                     */}
      {/* =================================================================== */}
      {subTab === 'backup' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-5 items-start">
          {/* Export */}
          <section className="rounded-2xl border border-[#DCE4DE] dark:border-[#24382F] bg-white dark:bg-[#13201A] p-5 space-y-4">
            <div className="space-y-1">
              <h2 className="text-base font-extrabold text-[#14201A] dark:text-[#EAF2ED] flex items-center gap-2">
                <Download className="w-5 h-5 text-[#0B5D3B] dark:text-[#6EE7B7]" />
                {bn ? 'ব্যাকআপ এক্সপোর্ট (JSON)' : 'Backup Export (JSON)'}
              </h2>
              <p className="text-xs text-[#5B6B62] dark:text-[#9BB0A4] leading-relaxed">
                {bn
                  ? 'users, messes এবং platform settings রপ্তানি করে। কোনো সিক্রেট বা সংবেদনশীল তথ্য অন্তর্ভুক্ত থাকে না।'
                  : 'Exports users, messes, and platform settings with all secrets and personal contact fields stripped.'}
              </p>
            </div>
            <div className="rounded-xl bg-[#F7F8F5] dark:bg-[#0D1612] border border-[#DCE4DE] dark:border-[#24382F] p-3 space-y-1">
              <div className="text-[11px] font-bold text-[#14201A] dark:text-[#EAF2ED]">
                {bn ? 'বাদ দেওয়া ফিল্ড:' : 'Automatically stripped fields:'}
              </div>
              <div className="text-[11px] font-mono text-[#5B6B62] dark:text-[#9BB0A4]">
                {STRIPPED_BACKUP_FIELDS.join(', ')}
              </div>
            </div>
            <button
              type="button"
              disabled={!canEdit || exportingBackup}
              onClick={() => void handleExportBackup()}
              className="w-full min-h-[46px] px-4 rounded-xl bg-[#0B5D3B] hover:bg-[#063D27] text-white text-sm font-bold inline-flex items-center justify-center gap-2 whitespace-nowrap cursor-pointer disabled:opacity-50"
            >
              {exportingBackup ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <FileJson className="w-4 h-4" />
              )}
              <span>
                {exportingBackup
                  ? bn
                    ? 'তৈরি হচ্ছে...'
                    : 'Generating...'
                  : bn
                    ? 'JSON ব্যাকআপ ডাউনলোড করুন'
                    : 'Download Backup JSON'}
              </span>
            </button>
          </section>

          {/* Import Preview */}
          <section className="rounded-2xl border border-[#DCE4DE] dark:border-[#24382F] bg-white dark:bg-[#13201A] p-5 space-y-4">
            <div className="space-y-1">
              <h2 className="text-base font-extrabold text-[#14201A] dark:text-[#EAF2ED] flex items-center gap-2">
                <Upload className="w-5 h-5 text-[#F97316]" />
                {bn ? 'ব্যাকআপ ইমপোর্ট প্রিভিউ' : 'Import Preview & Restore'}
              </h2>
              <p className="text-xs text-[#5B6B62] dark:text-[#9BB0A4] leading-relaxed">
                {bn
                  ? 'JSON ফাইল আপলোড করে কনটেন্ট যাচাই করুন। লাইভ হিসাব ও ইউজার অ্যাকাউন্ট সুরক্ষার জন্য শুধুমাত্র নিরাপদ সেটিংস রিস্টোর হবে।'
                  : 'Upload a backup JSON to validate and preview contents. Only safe settings keys can be restored to protect live user accounts and ledgers.'}
              </p>
            </div>

            <input
              ref={fileInputRef}
              type="file"
              accept="application/json,.json"
              onChange={(e) => void handleSelectBackupFile(e)}
              className="hidden"
            />
            <button
              type="button"
              disabled={!canEdit}
              onClick={() => fileInputRef.current?.click()}
              className="w-full min-h-[46px] px-4 rounded-xl border border-dashed border-[#0B5D3B]/60 bg-[#F4F9F5] dark:bg-[#0D1C15] text-sm font-bold text-[#0B5D3B] dark:text-[#6EE7B7] inline-flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
            >
              <Upload className="w-4 h-4" />
              <span>{bn ? 'ব্যাকআপ JSON ফাইল বাছাই করুন' : 'Choose Backup JSON File'}</span>
            </button>

            {importError && (
              <div className="rounded-xl bg-[#FEF2F2] dark:bg-[#3A1616]/50 border border-[#F3C6C6] p-3 text-xs font-semibold text-[#B42318] dark:text-[#FCA5A5]">
                {importError}
              </div>
            )}

            {importCandidate && (
              <div className="rounded-xl border border-[#FDBA74]/60 bg-[#FFF7ED] dark:bg-[#3A220E]/40 p-4 space-y-3">
                <div className="text-xs font-extrabold text-[#9A3412] dark:text-[#FDBA74]">
                  {importCandidate.fileName}
                </div>
                <div className="grid grid-cols-3 gap-2 text-center tabular-nums">
                  <div className="rounded-lg bg-white dark:bg-[#13201A] p-2">
                    <div className="text-base font-extrabold text-[#14201A] dark:text-[#EAF2ED]">
                      {importCandidate.preview.usersCount}
                    </div>
                    <div className="text-[10px] text-[#5B6B62] dark:text-[#9BB0A4]">Users</div>
                  </div>
                  <div className="rounded-lg bg-white dark:bg-[#13201A] p-2">
                    <div className="text-base font-extrabold text-[#14201A] dark:text-[#EAF2ED]">
                      {importCandidate.preview.messesCount}
                    </div>
                    <div className="text-[10px] text-[#5B6B62] dark:text-[#9BB0A4]">Messes</div>
                  </div>
                  <div className="rounded-lg bg-white dark:bg-[#13201A] p-2">
                    <div className="text-base font-extrabold text-[#0B5D3B] dark:text-[#6EE7B7]">
                      {importCandidate.preview.settingsKeys.length}
                    </div>
                    <div className="text-[10px] text-[#5B6B62] dark:text-[#9BB0A4]">Settings</div>
                  </div>
                </div>
                <div className="text-[11px] text-[#7C2D12] dark:text-[#FED7AA] space-y-0.5">
                  <div>
                    {bn ? 'রপ্তানির সময়:' : 'Exported:'}{' '}
                    {importCandidate.preview.exportedAt ?? '—'}
                  </div>
                  <div>
                    {bn ? 'রিস্টোরযোগ্য কী:' : 'Restorable keys:'}{' '}
                    {[
                      importCandidate.preview.hasSystemConfig ? 'systemConfig' : null,
                      importCandidate.preview.hasBroadcastTemplates ? 'broadcastTemplates' : null,
                    ]
                      .filter(Boolean)
                      .join(', ') || (bn ? 'কোনোটি নেই' : 'None')}
                  </div>
                </div>
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={() => setImportCandidate(null)}
                    disabled={importingSettings}
                    className="flex-1 min-h-[42px] rounded-xl border border-[#DCE4DE] dark:border-[#24382F] bg-white dark:bg-[#13201A] text-xs font-bold text-[#14201A] dark:text-[#EAF2ED] cursor-pointer"
                  >
                    {bn ? 'বাতিল' : 'Cancel'}
                  </button>
                  <button
                    type="button"
                    disabled={importingSettings}
                    onClick={() => setImportConfirmOpen(true)}
                    className="flex-1 min-h-[42px] rounded-xl bg-[#DC2626] hover:bg-[#B91C1C] text-white text-xs font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-60"
                  >
                    {importingSettings && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                    <span>{bn ? 'নিশ্চিত ও রিস্টোর' : 'Confirm Restore'}</span>
                  </button>
                </div>
              </div>
            )}
          </section>
        </div>
      )}

      {/* =================================================================== */}
      {/* TAB 5: AUDIT LOG SEARCH / FILTER / EXPORT CSV                       */}
      {/* =================================================================== */}
      {subTab === 'audit' && (
        <div className="space-y-4">
          {!isSuper ? (
            <div className="rounded-2xl border border-[#DCE4DE] dark:border-[#24382F] bg-white dark:bg-[#13201A] p-8 text-center space-y-2">
              <Lock className="w-7 h-7 text-[#5B6B62] mx-auto" />
              <div className="text-sm font-bold text-[#14201A] dark:text-[#EAF2ED]">
                {bn ? 'শুধুমাত্র সুপার অ্যাডমিনের জন্য' : 'Super Admin Only'}
              </div>
              <p className="text-xs text-[#5B6B62] dark:text-[#9BB0A4]">
                {bn
                  ? 'নিরাপত্তার জন্য অডিট লগ শুধুমাত্র সুপার অ্যাডমিন দেখতে পারেন।'
                  : 'Audit logs are restricted to Super Admin by Firestore security rules.'}
              </p>
            </div>
          ) : (
            <>
              <div className="rounded-2xl border border-[#DCE4DE] dark:border-[#24382F] bg-white dark:bg-[#13201A] p-4 space-y-3">
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-12 gap-2.5">
                  <div className="relative lg:col-span-4">
                    <Search className="w-4 h-4 text-[#5B6B62] absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                      type="text"
                      value={auditSearch}
                      onChange={(e) => setAuditSearch(e.target.value)}
                      placeholder={
                        bn ? 'ইমেইল, অ্যাকশন, কারণ বা আইডি খুঁজুন...' : 'Search email, action, reason, or ID...'
                      }
                      className="w-full min-h-[42px] pl-9 pr-3 rounded-xl border border-[#DCE4DE] dark:border-[#24382F] bg-[#F7F8F5] dark:bg-[#0D1612] text-xs sm:text-sm text-[#14201A] dark:text-[#EAF2ED]"
                    />
                  </div>
                  <select
                    value={auditActorFilter}
                    onChange={(e) => setAuditActorFilter(e.target.value)}
                    aria-label={bn ? 'অ্যাডমিন ফিল্টার' : 'Filter by actor'}
                    className="lg:col-span-3 min-h-[42px] px-3 rounded-xl border border-[#DCE4DE] dark:border-[#24382F] bg-[#F7F8F5] dark:bg-[#0D1612] text-xs sm:text-sm text-[#14201A] dark:text-[#EAF2ED]"
                  >
                    <option value="all">{bn ? 'সব অ্যাডমিন (Actor)' : 'All actors'}</option>
                    {auditActors.map((a) => (
                      <option key={a} value={a}>
                        {a}
                      </option>
                    ))}
                  </select>
                  <select
                    value={auditActionFilter}
                    onChange={(e) => setAuditActionFilter(e.target.value)}
                    aria-label={bn ? 'অ্যাকশন ফিল্টার' : 'Filter by action'}
                    className="lg:col-span-3 min-h-[42px] px-3 rounded-xl border border-[#DCE4DE] dark:border-[#24382F] bg-[#F7F8F5] dark:bg-[#0D1612] text-xs sm:text-sm text-[#14201A] dark:text-[#EAF2ED]"
                  >
                    <option value="all">{bn ? 'সব অ্যাকশন' : 'All actions'}</option>
                    {auditActions.map((a) => (
                      <option key={a} value={a}>
                        {a}
                      </option>
                    ))}
                  </select>
                  <select
                    value={auditTargetFilter}
                    onChange={(e) => setAuditTargetFilter(e.target.value)}
                    aria-label={bn ? 'টার্গেট ফিল্টার' : 'Filter by target'}
                    className="lg:col-span-2 min-h-[42px] px-3 rounded-xl border border-[#DCE4DE] dark:border-[#24382F] bg-[#F7F8F5] dark:bg-[#0D1612] text-xs sm:text-sm text-[#14201A] dark:text-[#EAF2ED]"
                  >
                    <option value="all">{bn ? 'সব ধরন' : 'All targets'}</option>
                    {auditTargets.map((t) => (
                      <option key={t} value={t}>
                        {t}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <label className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#5B6B62] dark:text-[#9BB0A4]">
                      <span>{bn ? 'থেকে:' : 'From:'}</span>
                      <input
                        type="date"
                        value={auditFromDate}
                        onChange={(e) => setAuditFromDate(e.target.value)}
                        className="min-h-[38px] px-2.5 rounded-lg border border-[#DCE4DE] dark:border-[#24382F] bg-[#F7F8F5] dark:bg-[#0D1612] text-xs text-[#14201A] dark:text-[#EAF2ED]"
                      />
                    </label>
                    <label className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#5B6B62] dark:text-[#9BB0A4]">
                      <span>{bn ? 'পর্যন্ত:' : 'To:'}</span>
                      <input
                        type="date"
                        value={auditToDate}
                        onChange={(e) => setAuditToDate(e.target.value)}
                        className="min-h-[38px] px-2.5 rounded-lg border border-[#DCE4DE] dark:border-[#24382F] bg-[#F7F8F5] dark:bg-[#0D1612] text-xs text-[#14201A] dark:text-[#EAF2ED]"
                      />
                    </label>
                    {(auditActorFilter !== 'all' ||
                      auditActionFilter !== 'all' ||
                      auditTargetFilter !== 'all' ||
                      auditFromDate ||
                      auditToDate ||
                      auditSearch.trim()) && (
                      <button
                        type="button"
                        onClick={() => {
                          setAuditSearch('');
                          setAuditActorFilter('all');
                          setAuditActionFilter('all');
                          setAuditTargetFilter('all');
                          setAuditFromDate('');
                          setAuditToDate('');
                        }}
                        className="min-h-[38px] px-3 rounded-lg text-xs font-bold text-[#F97316] hover:bg-[#FFF7ED] cursor-pointer"
                      >
                        {bn ? 'ফিল্টার রিসেট' : 'Reset'}
                      </button>
                    )}
                  </div>

                  <div className="flex items-center gap-2">
                    <span className="text-[11px] font-semibold text-[#5B6B62] tabular-nums">
                      {filteredAudit.length}/{auditLogs.length}
                    </span>
                    <button
                      type="button"
                      disabled={filteredAudit.length === 0}
                      onClick={handleExportAuditCsv}
                      className="min-h-[38px] px-3 rounded-xl bg-[#0B5D3B] hover:bg-[#063D27] text-white text-xs font-bold inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer disabled:opacity-50"
                    >
                      <FileSpreadsheet className="w-3.5 h-3.5" />
                      <span>CSV</span>
                    </button>
                    <button
                      type="button"
                      disabled={filteredAudit.length === 0}
                      onClick={handleExportAuditJson}
                      className="min-h-[38px] px-3 rounded-xl border border-[#DCE4DE] dark:border-[#24382F] hover:bg-[#EAF4EE] dark:hover:bg-[#1B2C24] text-[#14201A] dark:text-[#EAF2ED] text-xs font-bold inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer disabled:opacity-50"
                    >
                      <FileJson className="w-3.5 h-3.5" />
                      <span>JSON</span>
                    </button>
                  </div>
                </div>
              </div>

              {auditError && (
                <div className="rounded-xl bg-[#FEF2F2] dark:bg-[#3A1616]/50 border border-[#F3C6C6] p-3 text-sm text-[#B42318] dark:text-[#FCA5A5]">
                  {auditError}
                </div>
              )}

              {auditLoading ? (
                <div className="h-48 rounded-2xl bg-white dark:bg-[#13201A] border border-[#DCE4DE] dark:border-[#24382F] animate-pulse" />
              ) : filteredAudit.length === 0 ? (
                <div className="rounded-2xl border border-[#DCE4DE] dark:border-[#24382F] bg-white dark:bg-[#13201A] px-6 py-12 text-center text-sm text-[#5B6B62] dark:text-[#9BB0A4]">
                  {bn ? 'কোনো অডিট এন্ট্রি পাওয়া যায়নি।' : 'No matching audit entries.'}
                </div>
              ) : (
                <>
                  {/* Mobile cards */}
                  <div className="md:hidden space-y-2.5">
                    {filteredAudit.map((row) => (
                      <div
                        key={row.id}
                        className="rounded-2xl border border-[#DCE4DE] dark:border-[#24382F] bg-white dark:bg-[#13201A] p-3.5 space-y-1.5"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-mono text-xs font-bold text-[#0B5D3B] dark:text-[#6EE7B7]">
                            {row.action}
                          </span>
                          <span className="text-[11px] text-[#5B6B62] dark:text-[#9BB0A4] tabular-nums">
                            {formatDhakaTime(row.atMs)}
                          </span>
                        </div>
                        <div className="text-xs font-semibold text-[#14201A] dark:text-[#EAF2ED] break-all">
                          {row.actorEmail}
                        </div>
                        {(row.reason || row.details) && (
                          <div className="text-xs text-[#5B6B62] dark:text-[#9BB0A4] break-words">
                            {row.reason || row.details}
                          </div>
                        )}
                      </div>
                    ))}
                  </div>

                  {/* Desktop sticky-header table */}
                  <div className="hidden md:block rounded-2xl border border-[#DCE4DE] dark:border-[#24382F] bg-white dark:bg-[#13201A] overflow-hidden">
                    <div className="max-h-[520px] overflow-auto">
                      <table className="w-full text-left border-collapse text-xs">
                        <thead className="sticky top-0 bg-[#F7F8F5] dark:bg-[#0D1612] text-[#5B6B62] dark:text-[#9BB0A4] border-b border-[#DCE4DE] dark:border-[#24382F]">
                          <tr>
                            <th className="py-3 px-3.5 font-bold">{bn ? 'সময়' : 'Time (Dhaka)'}</th>
                            <th className="py-3 px-3.5 font-bold">{bn ? 'অ্যাডমিন' : 'Actor'}</th>
                            <th className="py-3 px-3.5 font-bold">{bn ? 'অ্যাকশন' : 'Action'}</th>
                            <th className="py-3 px-3.5 font-bold">{bn ? 'টার্গেট' : 'Target'}</th>
                            <th className="py-3 px-3.5 font-bold">{bn ? 'কারণ / বিবরণ' : 'Reason / Details'}</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-[#EAF0EC] dark:divide-[#24382F]">
                          {filteredAudit.map((row) => (
                            <tr key={row.id} className="hover:bg-[#F7F8F5]/70 dark:hover:bg-[#1E2E26]/40">
                              <td className="py-2.5 px-3.5 whitespace-nowrap tabular-nums text-[#5B6B62] dark:text-[#9BB0A4]">
                                {formatDhakaTime(row.atMs)}
                              </td>
                              <td className="py-2.5 px-3.5 text-[#14201A] dark:text-[#EAF2ED] font-semibold">
                                {row.actorEmail}
                              </td>
                              <td className="py-2.5 px-3.5 font-mono text-[#0B5D3B] dark:text-[#6EE7B7] font-bold">
                                {row.action}
                              </td>
                              <td className="py-2.5 px-3.5 text-[#5B6B62] dark:text-[#9BB0A4]">
                                {row.targetType}
                                {row.targetId ? ` · ${row.targetId.slice(0, 18)}` : ''}
                              </td>
                              <td className="py-2.5 px-3.5 text-[#14201A] dark:text-[#EAF2ED] max-w-xs truncate">
                                {row.reason || row.details || '—'}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>
                </>
              )}
            </>
          )}
        </div>
      )}

      {/* Confirm Feature Flag Toggle */}
      {pendingFlagConfirm && (
        <div className="fixed inset-0 z-50 bg-black/45 flex items-center justify-center p-4">
          <div className="w-full max-w-md rounded-2xl border border-[#DCE4DE] dark:border-[#24382F] bg-white dark:bg-[#13201A] p-5 space-y-4 shadow-xl">
            <h3 className="text-base font-extrabold text-[#14201A] dark:text-[#EAF2ED]">
              {bn
                ? `"${pendingFlagConfirm.key}" ফিচার ${pendingFlagConfirm.nextVal ? 'চালু' : 'বন্ধ'} করবেন?`
                : `Turn "${pendingFlagConfirm.key}" ${pendingFlagConfirm.nextVal ? 'ON' : 'OFF'}?`}
            </h3>
            <p className="text-sm text-[#5B6B62] dark:text-[#9BB0A4] leading-relaxed">
              {pendingFlagConfirm.nextVal
                ? bn
                  ? 'সব ইউজার পুনরায় এই ফিচার ব্যবহার করতে পারবেন।'
                  : 'Users will immediately regain access to this feature.'
                : bn
                  ? 'ইউজার মেনু থেকে এই ফিচার লুকিয়ে যাবে এবং সরাসরি লিংকে গেলে সাময়িক বন্ধ বার্তা দেখাবে।'
                  : 'This feature will be hidden from user navigation and guarded with a temporary unavailable notice.'}
            </p>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                disabled={savingControl}
                onClick={() => setPendingFlagConfirm(null)}
                className="min-h-[42px] px-4 rounded-xl border border-[#DCE4DE] dark:border-[#24382F] text-sm font-bold text-[#14201A] dark:text-[#EAF2ED] cursor-pointer"
              >
                {bn ? 'বাতিল' : 'Cancel'}
              </button>
              <button
                type="button"
                disabled={savingControl}
                onClick={() => void handleConfirmFlagToggle()}
                className="min-h-[42px] px-4 rounded-xl bg-[#0B5D3B] text-white text-sm font-bold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
              >
                {savingControl && <Loader2 className="w-4 h-4 animate-spin" />}
                <span>{bn ? 'নিশ্চিত করুন' : 'Confirm'}</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Confirm Maintenance Mode (Type-to-confirm + Reason) */}
      <DangerConfirmModal
        open={pendingMaintConfirm !== null}
        title={
          pendingMaintConfirm
            ? bn
              ? 'মেইনটেন্যান্স মোড চালু করবেন?'
              : 'Enable Maintenance Mode?'
            : bn
              ? 'মেইনটেন্যান্স মোড বন্ধ করবেন?'
              : 'Disable Maintenance Mode?'
        }
        description={
          pendingMaintConfirm
            ? bn
              ? 'সব ইউজার পেজে সতর্কবার্তা ব্যানার দেখাবে এবং সাধারণ ইউজারদের লেখা (write) বন্ধ থাকবে। অ্যাডমিনরা অব্যাহতিপ্রাপ্ত থাকবেন।'
              : 'All user routes will show the maintenance banner and non-admin writes will be blocked. Admins stay exempt.'
            : bn
              ? 'সাধারণ ইউজারদের জন্য অ্যাপ পুনরায় সম্পূর্ণভাবে চালু হবে।'
              : 'Normal read/write access will resume for all users.'
        }
        confirmWord={pendingMaintConfirm ? 'MAINTENANCE' : 'RESUME'}
        tone={pendingMaintConfirm ? 'warning' : 'danger'}
        requireReason
        busy={savingControl}
        confirmLabel={bn ? 'নিশ্চিত করুন' : 'Confirm'}
        onCancel={() => setPendingMaintConfirm(null)}
        onConfirm={(reasonText) => handleConfirmMaintenance(reasonText)}
      />

      {/* Confirm Backup JSON Import (Type-to-confirm + Reason) */}
      <DangerConfirmModal
        open={importConfirmOpen && Boolean(importCandidate)}
        title={bn ? 'ব্যাকআপ সেটিংস রিস্টোর করবেন?' : 'Restore settings from backup?'}
        description={
          bn
            ? 'এই ইমপোর্ট বর্তমান সিস্টেম ও ব্রডকাস্ট টেমপ্লেট সেটিংস প্রতিস্থাপন করবে। কাজটি অডিট লগে সংরক্ষিত হবে।'
            : 'This import will overwrite the current system and broadcast template settings. This action is audited.'
        }
        confirmWord="IMPORT"
        tone="warning"
        requireReason
        busy={importingSettings}
        confirmLabel={bn ? 'রিস্টোর নিশ্চিত করুন' : 'Confirm Restore'}
        onCancel={() => setImportConfirmOpen(false)}
        onConfirm={() => handleConfirmImport()}
      />

      {/* Confirm Delete Error Log */}
      {deleteConfirmErr && (
        <div className="fixed inset-0 z-50 bg-black/45 flex items-center justify-center p-4">
          <div className="w-full max-w-md rounded-2xl border border-[#DCE4DE] dark:border-[#24382F] bg-white dark:bg-[#13201A] p-5 space-y-4 shadow-xl">
            <h3 className="text-base font-extrabold text-[#14201A] dark:text-[#EAF2ED]">
              {bn ? 'এরর লগ মুছে ফেলবেন?' : 'Delete error log entry?'}
            </h3>
            <p className="text-xs text-[#5B6B62] dark:text-[#9BB0A4] break-words">
              {deleteConfirmErr.message}
            </p>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                disabled={errorBusyId === deleteConfirmErr.id}
                onClick={() => setDeleteConfirmErr(null)}
                className="min-h-[42px] px-4 rounded-xl border border-[#DCE4DE] dark:border-[#24382F] text-sm font-bold text-[#14201A] dark:text-[#EAF2ED] cursor-pointer"
              >
                {bn ? 'বাতিল' : 'Cancel'}
              </button>
              <button
                type="button"
                disabled={errorBusyId === deleteConfirmErr.id}
                onClick={() => void handleConfirmDeleteError()}
                className="min-h-[42px] px-4 rounded-xl bg-[#B42318] text-white text-sm font-bold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
              >
                {errorBusyId === deleteConfirmErr.id && <Loader2 className="w-4 h-4 animate-spin" />}
                <span>{bn ? 'মুছে ফেলুন' : 'Delete'}</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
