import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Link,
  Navigate,
  useLocation,
  useNavigate,
  useParams,
} from 'react-router-dom';
import { ArrowLeft, LogOut, ShieldX } from 'lucide-react';
import { AdminAnalyticsTab } from '../../components/admin/AdminAnalyticsTab';
import { AdminAppUpdateTab } from '../../components/admin/AdminAppUpdateTab';
import { AdminBroadcastsTab } from '../../components/admin/AdminBroadcastsTab';
import { AdminDashboardTab } from '../../components/admin/AdminDashboardTab';
import { AdminLayout, type AdminAlertSummary, type AdminTabId } from '../../components/admin/AdminLayout';
import { AdminMessesTab } from '../../components/admin/AdminMessesTab';
import { AdminSettingsPanel } from '../../components/admin/AdminSettingsPanel';
import { AdminStaffTab } from '../../components/admin/AdminStaffTab';
import { AdminSupportTab } from '../../components/admin/AdminSupportTab';
import { AdminSystemTab } from '../../components/admin/AdminSystemTab';
import { AdminGrowthSeoTab } from '../../components/admin/AdminGrowthSeoTab';
import { AdminPromosTab } from '../../components/admin/AdminPromosTab';
import { AdminToLetTab } from '../../components/admin/AdminToLetTab';
import { AdminUsersTab } from '../../components/admin/AdminUsersTab';
import { AdminVerificationTab } from '../../components/admin/AdminVerificationTab';
import { AdminAccessDenied } from '../../components/admin/AdminAccessDenied';
import { AdminTwoFactorSetupPanel } from '../../components/admin/AdminTwoFactorGate';
import { fetchOpenModerationCountAdmin } from '../../lib/adminFeedStudioService';
import { useAdminAuth } from '../../contexts/AdminAuthContext';
import { usePreferences } from '../../contexts/PreferencesContext';
import { bi } from '../../lib/i18n';
import { isHardcodedSuperAdminOwner, type PlatformAdminRole } from '../../lib/adminConfig';
import type { BroadcastSegment } from '../../lib/adminIntelligenceEngine';
import {
  canManageStaff,
  canPerformManagerAdminAction,
} from '../../lib/adminEngine';
import {
  canRoleAccessTab,
  DEFAULT_PERMISSION_MATRIX,
  type PermissionMatrix,
} from '../../lib/adminSecurityEngine';
import {
  clearLocalAdminSessionId,
  getLocalAdminSessionId,
  subscribeAdminSessionDoc,
  subscribeAdminTwoFactorState,
  subscribePermissionMatrix,
  subscribeSecurityPolicy,
  touchAdminSessionDoc,
  type AdminSecurityPolicy,
  type AdminTwoFactorState,
} from '../../lib/adminSecurityService';
import {
  appendPlatformAudit,
  clearAdminSession,
  ensureSuperAdminConfigBootstrap,
  getAdminDenialDetails,
  getAdminSession,
  hasValidAdminSession,
  resolveAdminAccess,
  subscribeMyStaffRecord,
  touchAdminLinkedUserLastActive,
  touchAdminSession,
  type AdminDenialReasonCode,
} from '../../lib/adminService';

const VALID_ADMIN_TABS: readonly AdminTabId[] = [
  'dashboard',
  'analytics',
  'messes',
  'users',
  'verification',
  'support',
  'feed-studio',
  'to-let',
  'broadcasts',
  'promos',
  'growth',
  'referrals',
  'areas',
  'system',
  'audit',
  'backup',
  'feature-flags',
  'staff',
  'app-update',
  'settings',
];

function resolveAdminTab(rawTab?: string): AdminTabId {
  const candidate = (rawTab || 'dashboard').toLowerCase();
  if ((VALID_ADMIN_TABS as readonly string[]).includes(candidate)) {
    return candidate as AdminTabId;
  }
  return 'dashboard';
}

type GateState =
  | { status: 'checking' }
  | { status: 'redirect_login'; reason?: 'idle' | 'revoked' }
  | {
      status: 'denied';
      reasonCode: AdminDenialReasonCode;
      email: string;
      transferredToEmail?: string | null;
    }
  | { status: 'granted'; role: PlatformAdminRole; email: string };

export const AdminShellPage: React.FC = () => {
  const {
    adminUser: user,
    adminAuthReady: authReady,
    logoutAdmin: logout,
  } = useAdminAuth();
  const { lang, t } = usePreferences();
  const { tab: rawTab } = useParams<{ tab?: string }>();
  const navigate = useNavigate();
  const location = useLocation();

  const activeTab = resolveAdminTab(rawTab);

  const [gate, setGate] = useState<GateState>({ status: 'checking' });
  const [deepMessId, setDeepMessId] = useState<string | null>(null);
  const [deepUserId, setDeepUserId] = useState<string | null>(null);
  const [broadcastPrefill, setBroadcastPrefill] = useState<{
    segment: BroadcastSegment;
    messId?: string;
    title?: string;
    body?: string;
  } | null>(null);
  const [permissionMatrix, setPermissionMatrix] = useState<PermissionMatrix>(
    DEFAULT_PERMISSION_MATRIX
  );
  const [securityPolicy, setSecurityPolicy] = useState<AdminSecurityPolicy>({
    require2FAForAllStaff: false,
    updatedByEmail: null,
    updatedAtMs: null,
  });
  const [twoFAState, setTwoFAState] = useState<AdminTwoFactorState | null>(null);
  const [headerAlerts, setHeaderAlerts] = useState<AdminAlertSummary>({
    openReports: 0,
    atRiskMesses: 0,
    inactiveMesses: 0,
    pendingVerification: 0,
  });
  const loggedDeniedRef = useRef<string | null>(null);

  useEffect(() => {
    if (gate.status !== 'granted') return;
    let cancelled = false;
    void fetchOpenModerationCountAdmin()
      .then((count) => {
        if (!cancelled) {
          setHeaderAlerts((prev) => ({ ...prev, openReports: count }));
        }
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [gate.status]);

  useEffect(() => {
    if (!authReady) return;
    if (!user) {
      setGate({ status: 'redirect_login' });
      return;
    }

    let cancelled = false;
    setGate({ status: 'checking' });

    void resolveAdminAccess(user, lang).then(async (res) => {
      if (cancelled) return;
      if (!res.allowed) {
        clearAdminSession(user.uid);
        if (res.reasonCode === 'pending_super_admin_transfer') {
          if (!cancelled) {
            setGate({ status: 'redirect_login' });
          }
          return;
        }
        if (res.email && loggedDeniedRef.current !== `${user.uid}:${res.reasonCode}`) {
          loggedDeniedRef.current = `${user.uid}:${res.reasonCode}`;
          void appendPlatformAudit({
            actorEmail: res.email,
            action: 'login_denied',
            targetType: 'auth',
            reason: res.reasonCode,
            details: `সরাসরি ${location.pathname} এ প্রবেশের চেষ্টা প্রত্যাখ্যাত`,
          });
        }
        if (!cancelled) {
          setGate({
            status: 'denied',
            reasonCode: res.reasonCode,
            email: res.email,
            transferredToEmail: res.transferredToEmail ?? null,
          });
        }
        return;
      }

      // Enforce explicit admin portal login + 12-hour idle timeout
      const existingSession = getAdminSession(user.uid);
      if (!existingSession) {
        setGate({ status: 'redirect_login' });
        return;
      }
      if (!hasValidAdminSession(user.uid)) {
        clearAdminSession(user.uid);
        setGate({ status: 'redirect_login', reason: 'idle' });
        return;
      }

      if (res.role === 'super_admin') {
        if (isHardcodedSuperAdminOwner(res.email)) {
          void ensureSuperAdminConfigBootstrap(res.email);
        } else {
          const boot = await ensureSuperAdminConfigBootstrap(res.email);
          if (cancelled) return;
          if (!boot.ok && boot.code === 'permission-denied') {
            setGate({
              status: 'denied',
              reasonCode: 'not_allowlisted',
              email: res.email,
              transferredToEmail: null,
            });
            return;
          }
        }
      }

      touchAdminSession(user.uid);
      void touchAdminLinkedUserLastActive(user.uid);
      setGate({ status: 'granted', role: res.role, email: res.email });
    });

    return () => {
      cancelled = true;
    };
  }, [authReady, user?.uid, user?.email, user?.emailVerified]);

  // Real-time staff revocation listener (only for non-Super-Admin staff)
  useEffect(() => {
    if (gate.status !== 'granted' || gate.role === 'super_admin' || !user) {
      return;
    }
    const unsub = subscribeMyStaffRecord(
      gate.email,
      () => {
        clearAdminSession(user.uid);
        clearLocalAdminSessionId(user.uid);
        navigate('/admin/login?reason=revoked', { replace: true });
      },
      (updatedRole) => {
        setGate((prev) =>
          prev.status === 'granted' && prev.role !== updatedRole
            ? { ...prev, role: updatedRole }
            : prev
        );
      }
    );
    return () => unsub();
  }, [gate.status, gate.status === 'granted' ? gate.role : null, gate.status === 'granted' ? gate.email : null, user?.uid, navigate]);

  // Real-time permission matrix, 2FA policy, and current user's 2FA state
  useEffect(() => {
    if (gate.status !== 'granted') return;
    const unsubMatrix = subscribePermissionMatrix(setPermissionMatrix);
    const unsubPolicy = subscribeSecurityPolicy(setSecurityPolicy);
    const unsub2FA = subscribeAdminTwoFactorState(gate.email, setTwoFAState);
    return () => {
      unsubMatrix();
      unsubPolicy();
      unsub2FA();
    };
  }, [gate.status, gate.status === 'granted' ? gate.email : null]);

  // Real-time current-device session revocation listener
  useEffect(() => {
    if (gate.status !== 'granted' || !user) return;
    const sid = getLocalAdminSessionId(user.uid);
    if (!sid) return;
    void touchAdminSessionDoc(sid);
    const unsub = subscribeAdminSessionDoc(sid, () => {
      clearAdminSession(user.uid);
      clearLocalAdminSessionId(user.uid);
      void logout();
      navigate('/admin/login?reason=revoked', { replace: true });
    });
    const hb = window.setInterval(() => {
      void touchAdminSessionDoc(sid);
    }, 120_000);
    return () => {
      unsub();
      window.clearInterval(hb);
    };
  }, [gate.status, user?.uid, logout, navigate]);

  const handleSelectTab = useCallback(
    (tab: AdminTabId) => {
      navigate(tab === 'dashboard' ? '/admin' : `/admin/${tab}`);
    },
    [navigate]
  );

  const handleAdminLogout = useCallback(async () => {
    if (gate.status === 'granted') {
      void appendPlatformAudit({
        actorEmail: gate.email,
        action: 'logout',
        targetType: 'auth',
        details: 'অ্যাডমিন প্যানেল থেকে লগআউট',
      });
    }
    clearAdminSession(user?.uid);
    clearLocalAdminSessionId(user?.uid);
    await logout();
    navigate('/admin/login', { replace: true });
  }, [gate, user?.uid, logout, navigate]);

  const handleIdleTimeout = useCallback(() => {
    clearAdminSession(user?.uid);
    clearLocalAdminSessionId(user?.uid);
    navigate('/admin/login?reason=idle', { replace: true });
  }, [user?.uid, navigate]);

  if (!authReady || gate.status === 'checking') {
    return (
      <div
        aria-busy="true"
        aria-label={bi(lang, 'লোড হচ্ছে...', 'Loading...')}
        className="min-h-[calc(100dvh-var(--env-bar-height))] bg-[#F7F8F5] dark:bg-[#0D1612] flex flex-col lg:flex-row"
      >
        {/* Sidebar skeleton */}
        <aside className="hidden lg:flex lg:flex-col w-64 shrink-0 bg-[#063D27] p-5 space-y-4">
          <div className="h-10 rounded-xl bg-white/15 animate-pulse" />
          <div className="h-14 rounded-xl bg-white/10 animate-pulse" />
          <div className="space-y-2 pt-2">
            {Array.from({ length: 8 }).map((_, i) => (
              <div key={i} className="h-10 rounded-xl bg-white/10 animate-pulse" />
            ))}
          </div>
        </aside>
        {/* Mobile header skeleton */}
        <div className="lg:hidden h-14 bg-[#063D27] px-4 flex items-center justify-between">
          <div className="h-5 w-36 rounded-lg bg-white/15 animate-pulse" />
          <div className="h-8 w-16 rounded-lg bg-white/15 animate-pulse" />
        </div>
        {/* Content skeleton */}
        <main className="flex-1 p-4 sm:p-6 lg:p-8 max-w-7xl w-full mx-auto space-y-5">
          <div className="flex items-center justify-between gap-4">
            <div className="space-y-2">
              <div className="h-7 w-48 rounded-xl bg-[#E3E9E4] dark:bg-[#1E2E26] animate-pulse" />
              <div className="h-4 w-72 max-w-[70vw] rounded-lg bg-[#E3E9E4]/70 dark:bg-[#1E2E26]/70 animate-pulse" />
            </div>
            <div className="h-10 w-24 rounded-xl bg-[#E3E9E4] dark:bg-[#1E2E26] animate-pulse" />
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
            {Array.from({ length: 4 }).map((_, i) => (
              <div
                key={i}
                className="h-28 rounded-2xl bg-white dark:bg-[#13201A] border border-[#E3E9E4] dark:border-[#24372E] animate-pulse"
              />
            ))}
          </div>
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
            <div className="lg:col-span-7 h-64 rounded-2xl bg-white dark:bg-[#13201A] border border-[#E3E9E4] dark:border-[#24372E] animate-pulse" />
            <div className="lg:col-span-5 h-64 rounded-2xl bg-white dark:bg-[#13201A] border border-[#E3E9E4] dark:border-[#24372E] animate-pulse" />
          </div>
        </main>
      </div>
    );
  }

  if (gate.status === 'redirect_login') {
    const query = gate.reason ? `?reason=${gate.reason}` : '';
    return (
      <Navigate
        to={`/admin/login${query}`}
        state={{ from: location }}
        replace
      />
    );
  }

  if (gate.status === 'denied') {
    const denial = getAdminDenialDetails(
      gate.reasonCode,
      gate.email,
      lang,
      gate.transferredToEmail
    );
    return (
      <div className="min-h-[calc(100dvh-var(--env-bar-height))] bg-[#F7F8F5] dark:bg-[#0D1612] text-[#14201A] dark:text-[#ECF3EE] flex items-center justify-center p-4">
        <div className="w-full max-w-md rounded-2xl bg-white dark:bg-[#13201A] border border-[#E3E9E4] dark:border-[#24372E] shadow-soft p-6 sm:p-8 text-center space-y-5">
          <div className="w-14 h-14 mx-auto rounded-2xl bg-[#FEF2F2] dark:bg-[#311618] text-[#DC2626] flex items-center justify-center">
            <ShieldX className="w-7 h-7" />
          </div>
          <div className="space-y-1.5">
            <h1 className="text-xl font-bold text-[#14201A] dark:text-[#ECF3EE]">
              {denial.title}
            </h1>
            <p className="text-sm text-[#5B6B62] dark:text-[#98ABA0] leading-relaxed">
              {denial.message}
            </p>
          </div>
          <div className="flex flex-col sm:flex-row gap-2.5 pt-1">
            <Link
              to="/"
              className="flex-1 min-h-[46px] px-4 rounded-xl bg-[#0B5D3B] hover:bg-[#063D27] text-white text-sm font-bold inline-flex items-center justify-center gap-2 whitespace-nowrap transition-colors"
            >
              <ArrowLeft className="w-4 h-4 shrink-0" />
              <span>{t('admin.backHome')}</span>
            </Link>
            <button
              type="button"
              onClick={async () => {
                clearAdminSession(user?.uid);
                await logout();
                navigate('/admin/login', { replace: true });
              }}
              className="flex-1 min-h-[46px] px-4 rounded-xl border border-[#E3E9E4] dark:border-[#24372E] hover:bg-[#F7F8F5] dark:hover:bg-[#1B2C24] text-[#14201A] dark:text-[#ECF3EE] text-sm font-semibold inline-flex items-center justify-center gap-2 whitespace-nowrap transition-colors cursor-pointer"
            >
              <LogOut className="w-4 h-4 shrink-0" />
              <span>{bi(lang, 'অন্য অ্যাকাউন্ট', 'Switch account')}</span>
            </button>
          </div>
        </div>
      </div>
    );
  }

  // Enforce mandatory 2FA setup gate when Super Admin requires 2FA for all staff
  if (
    securityPolicy.require2FAForAllStaff &&
    twoFAState !== null &&
    !twoFAState.enabled
  ) {
    return (
      <AdminTwoFactorSetupPanel
        email={gate.email}
        mandatory
        onComplete={() =>
          setTwoFAState((prev) =>
            prev ? { ...prev, enabled: true } : prev
          )
        }
        onLogout={() => void handleAdminLogout()}
      />
    );
  }

  // Enforce per-tab role access via Permission Matrix — explicit honest denial on direct URL access!
  const tabAllowed = canRoleAccessTab(gate.role, activeTab, permissionMatrix);
  const TAB_DENIAL_LABELS: Record<AdminTabId, string> = {
    dashboard: bi(lang, 'ড্যাশবোর্ড', 'Dashboard'),
    analytics: bi(lang, 'অ্যানালিটিক্স', 'Analytics'),
    messes: bi(lang, 'মেসসমূহ', 'Messes'),
    users: bi(lang, 'ইউজার', 'Users'),
    verification: bi(lang, 'ভেরিফিকেশন', 'Verification'),
    support: bi(lang, 'সাপোর্ট', 'Support'),
    'feed-studio': bi(lang, 'ফিড স্টুডিও', 'Feed Studio'),
    'to-let': bi(lang, 'মডারেশন', 'Moderation'),
    broadcasts: bi(lang, 'ঘোষণা', 'Broadcast'),
    promos: bi(lang, 'ক্রস-প্রোমো', 'Cross-Promo'),
    growth: bi(lang, 'গ্রোথ ও SEO', 'Growth & SEO'),
    referrals: bi(lang, 'রেফারেল', 'Referrals'),
    areas: bi(lang, 'এলাকা', 'Areas'),
    system: bi(lang, 'সিস্টেম হেলথ', 'Health'),
    audit: bi(lang, 'অডিট লগ', 'Audit'),
    backup: bi(lang, 'ব্যাকআপ', 'Backup'),
    'feature-flags': bi(lang, 'ফিচার ফ্ল্যাগ', 'Feature Flags'),
    staff: bi(lang, 'স্টাফ ও নিরাপত্তা', 'Staff & Security'),
    'app-update': bi(lang, 'অ্যাপ আপডেট', 'App Update'),
    settings: bi(lang, 'সেটিংস', 'Settings'),
  };

  return (
    <AdminLayout
      uid={user!.uid}
      adminEmail={gate.email}
      adminRole={gate.role}
      activeTab={activeTab}
      permissionMatrix={permissionMatrix}
      alerts={headerAlerts}
      onSelectTab={handleSelectTab}
      onOpenMess={(messId) => {
        setDeepMessId(messId);
        handleSelectTab('messes');
      }}
      onOpenUser={(uid) => {
        setDeepUserId(uid);
        handleSelectTab('users');
      }}
      onLogout={() => void handleAdminLogout()}
      onIdleTimeout={handleIdleTimeout}
    >
      {!tabAllowed ? (
        <AdminAccessDenied
          role={gate.role}
          sectionLabel={TAB_DENIAL_LABELS[activeTab]}
          onGoBack={() => handleSelectTab('dashboard')}
        />
      ) : (
      <>
      {activeTab === 'dashboard' && (
        <AdminDashboardTab
          onOpenMess={(messId) => {
            setDeepMessId(messId);
            handleSelectTab('messes');
          }}
          onOpenUser={(uid) => {
            setDeepUserId(uid);
            handleSelectTab('users');
          }}
          onNavigateTab={handleSelectTab}
          onAlertsLoaded={(next) => setHeaderAlerts(next)}
        />
      )}

      {activeTab === 'analytics' && (
        <AdminAnalyticsTab
          canBroadcast={canPerformManagerAdminAction(gate.role)}
          onOpenMess={(messId) => {
            setDeepMessId(messId);
            handleSelectTab('messes');
          }}
          onBroadcastMess={(mess) => {
            setBroadcastPrefill({
              segment: 'single',
              messId: mess.id,
              title:
                lang === 'en'
                  ? `Checking in on ${mess.name}`
                  : `${mess.name} — আপডেট রিমাইন্ডার`,
              body:
                lang === 'en'
                  ? 'We noticed your mess has been inactive for a while. Log in to update meals/bazar or reach out if you need help.'
                  : 'বেশ কিছুদিন আপনার মেসে কোনো নতুন এন্ট্রি দেখা যায়নি। প্রয়োজনে লগইন করে মিল/বাজার আপডেট করুন অথবা সহায়তা চাইলে জানান।',
            });
            handleSelectTab('broadcasts');
          }}
          onBroadcastInactive={() => {
            setBroadcastPrefill({
              segment: 'inactive',
              title:
                lang === 'en'
                  ? 'Need help keeping your mess updated?'
                  : 'মেস হিসাব আপডেট রাখতে কোনো সাহায্য লাগবে?',
              body:
                lang === 'en'
                  ? 'We noticed your mess has had low activity recently. Open MessFamily anytime to resume meals, bazar, and monthly tracking.'
                  : 'সম্প্রতি আপনার মেসে কার্যক্রম কম দেখা যাচ্ছে। যেকোনো সময় অ্যাপে প্রবেশ করে মিল, বাজার ও মাসের হিসাব চালিয়ে যেতে পারেন।',
            });
            handleSelectTab('broadcasts');
          }}
        />
      )}

      {(activeTab === 'growth' ||
        activeTab === 'referrals' ||
        activeTab === 'areas') && (
        <AdminGrowthSeoTab
          actorEmail={gate.email}
          adminRole={gate.role}
          initialSubTab={
            activeTab === 'referrals'
              ? 'referrals'
              : activeTab === 'areas'
                ? 'areas'
                : 'seo'
          }
          onOpenUser={(uid) => {
            setDeepUserId(uid);
            handleSelectTab('users');
          }}
          onBroadcastMess={(messId, title, body) => {
            setBroadcastPrefill({
              segment: 'single',
              messId,
              title,
              body,
            });
            handleSelectTab('broadcasts');
          }}
        />
      )}

      {activeTab === 'verification' && (
        <AdminVerificationTab
          actorEmail={gate.email}
          adminRole={gate.role}
          onOpenMess={(messId) => {
            setDeepMessId(messId);
            handleSelectTab('messes');
          }}
        />
      )}

      {(activeTab === 'promos' || activeTab === 'feed-studio') && (
        <AdminPromosTab
          actorEmail={gate.email}
          adminRole={gate.role}
          initialStudioTab={activeTab === 'feed-studio' ? 'studio' : 'ads'}
          onOpenModeration={() => handleSelectTab('to-let')}
        />
      )}

      {activeTab === 'support' && (
        <AdminSupportTab
          actorEmail={gate.email}
          adminRole={gate.role}
          onOpenUser={(uid) => {
            setDeepUserId(uid);
            handleSelectTab('users');
          }}
        />
      )}

      {activeTab === 'messes' && (
        <AdminMessesTab
          actorUid={user!.uid}
          actorEmail={gate.email}
          adminRole={gate.role}
          initialSelectedMessId={deepMessId}
          onClearInitialSelection={() => setDeepMessId(null)}
          onBroadcastMess={(mess) => {
            setBroadcastPrefill({
              segment: 'single',
              messId: mess.id,
              title: '',
              body: '',
            });
            handleSelectTab('broadcasts');
          }}
        />
      )}

      {activeTab === 'users' && (
        <AdminUsersTab
          actorUid={user!.uid}
          actorEmail={gate.email}
          adminRole={gate.role}
          initialSelectedUid={deepUserId}
          onClearInitialSelection={() => setDeepUserId(null)}
          onOpenModeration={() => handleSelectTab('to-let')}
          onOpenSupport={() => handleSelectTab('support')}
        />
      )}

      {activeTab === 'to-let' && (
        <AdminToLetTab
          actorUid={user!.uid}
          actorEmail={gate.email}
          adminRole={gate.role}
        />
      )}

      {activeTab === 'broadcasts' &&
        canPerformManagerAdminAction(gate.role) && (
          <AdminBroadcastsTab
            actorUid={user!.uid}
            actorEmail={gate.email}
            initialPrefill={broadcastPrefill}
            onClearInitialPrefill={() => setBroadcastPrefill(null)}
          />
        )}

      {activeTab === 'app-update' &&
        canPerformManagerAdminAction(gate.role) && (
          <AdminAppUpdateTab actorEmail={gate.email} />
        )}

      {activeTab === 'staff' && canManageStaff(gate.role) && (
        <AdminStaffTab actorUid={user!.uid} actorEmail={gate.email} />
      )}

      {(activeTab === 'system' ||
        activeTab === 'audit' ||
        activeTab === 'backup' ||
        activeTab === 'feature-flags') && (
        <AdminSystemTab
          actorEmail={gate.email}
          adminRole={gate.role}
          initialSubTab={
            activeTab === 'audit'
              ? 'audit'
              : activeTab === 'backup'
                ? 'backup'
                : activeTab === 'feature-flags'
                  ? 'controls'
                  : 'health'
          }
        />
      )}

      {activeTab === 'settings' && (
        <AdminSettingsPanel
          actorEmail={gate.email}
          adminRole={gate.role}
          onNavigateTab={handleSelectTab}
          canManageStaff={canManageStaff(gate.role)}
          canEditAppUpdate={canPerformManagerAdminAction(gate.role)}
        />
      )}
      </>
      )}
    </AdminLayout>
  );
};
