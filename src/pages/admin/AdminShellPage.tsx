import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Link,
  Navigate,
  useLocation,
  useNavigate,
  useParams,
} from 'react-router-dom';
import { ArrowLeft, Loader2, LogOut, ShieldX } from 'lucide-react';
import { AdminAppUpdateTab } from '../../components/admin/AdminAppUpdateTab';
import { AdminBroadcastsTab } from '../../components/admin/AdminBroadcastsTab';
import { AdminDashboardTab } from '../../components/admin/AdminDashboardTab';
import {
  AdminLayout,
  type AdminTabId,
} from '../../components/admin/AdminLayout';
import { AdminMessesTab } from '../../components/admin/AdminMessesTab';
import { AdminStaffTab } from '../../components/admin/AdminStaffTab';
import { AdminSystemTab } from '../../components/admin/AdminSystemTab';
import { AdminToLetTab } from '../../components/admin/AdminToLetTab';
import { AdminUsersTab } from '../../components/admin/AdminUsersTab';
import { useAdminAuth } from '../../contexts/AdminAuthContext';
import { usePreferences } from '../../contexts/PreferencesContext';
import { bi } from '../../lib/i18n';
import type { PlatformAdminRole } from '../../lib/adminConfig';
import {
  canManageStaff,
  canPerformManagerAdminAction,
} from '../../lib/adminEngine';
import {
  appendPlatformAudit,
  clearAdminSession,
  getAdminSession,
  hasValidAdminSession,
  resolveAdminAccess,
  subscribeMyStaffRecord,
  touchAdminSession,
} from '../../lib/adminService';

const VALID_ADMIN_TABS: readonly AdminTabId[] = [
  'dashboard',
  'messes',
  'users',
  'to-let',
  'broadcasts',
  'app-update',
  'staff',
  'system',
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
  | { status: 'denied'; message: string }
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
  const loggedDeniedRef = useRef<string | null>(null);

  useEffect(() => {
    if (!authReady) return;
    if (!user) {
      setGate({ status: 'redirect_login' });
      return;
    }

    let cancelled = false;
    setGate({ status: 'checking' });

    void resolveAdminAccess(user).then(async (res) => {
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
          setGate({ status: 'denied', message: res.message });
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

      touchAdminSession(user.uid);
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
    await logout();
    navigate('/admin/login', { replace: true });
  }, [gate, user?.uid, logout, navigate]);

  const handleIdleTimeout = useCallback(() => {
    clearAdminSession(user?.uid);
    navigate('/admin/login?reason=idle', { replace: true });
  }, [user?.uid, navigate]);

  if (!authReady || gate.status === 'checking') {
    return (
      <div className="min-h-[calc(100dvh-var(--env-bar-height))] bg-[#F7F8F5] flex items-center justify-center p-4">
        <div className="flex items-center gap-2.5 text-sm font-semibold text-[#5B6B62]">
          <Loader2 className="w-5 h-5 animate-spin text-[#0B5D3B]" />
          <span>{bi(lang, 'যাচাই করা হচ্ছে...', 'Verifying...')}</span>
        </div>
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
    return (
      <div className="min-h-[calc(100dvh-var(--env-bar-height))] bg-[#F7F8F5] text-[#14201A] flex items-center justify-center p-4">
        <div className="w-full max-w-md rounded-2xl bg-white border border-[#E3E9E4] shadow-soft p-6 sm:p-8 text-center space-y-5">
          <div className="w-14 h-14 mx-auto rounded-2xl bg-[#FEF2F2] text-[#DC2626] flex items-center justify-center">
            <ShieldX className="w-7 h-7" />
          </div>
          <div className="space-y-1.5">
            <h1 className="text-xl font-bold text-[#14201A]">
              {bi(lang, 'অনুমতি নেই', 'Access denied')}
            </h1>
            <p className="text-sm text-[#5B6B62] leading-relaxed">
              {gate.message}
            </p>
          </div>
          <div className="flex flex-col sm:flex-row gap-2.5 pt-1">
            <Link
              to="/"
              className="flex-1 min-h-[46px] px-4 rounded-xl bg-[#0B5D3B] hover:bg-[#063D27] text-white text-sm font-bold inline-flex items-center justify-center gap-2 transition-colors"
            >
              <ArrowLeft className="w-4 h-4" />
              <span>{t('admin.backHome')}</span>
            </Link>
            <button
              type="button"
              onClick={async () => {
                clearAdminSession(user?.uid);
                await logout();
                navigate('/admin/login', { replace: true });
              }}
              className="flex-1 min-h-[46px] px-4 rounded-xl border border-[#E3E9E4] hover:bg-[#F7F8F5] text-[#14201A] text-sm font-semibold inline-flex items-center justify-center gap-2 transition-colors cursor-pointer"
            >
              <LogOut className="w-4 h-4" />
              <span>{bi(lang, 'অন্য অ্যাকাউন্ট', 'Switch account')}</span>
            </button>
          </div>
        </div>
      </div>
    );
  }

  // Enforce per-tab role access cleanly
  const effectiveTab: AdminTabId =
    activeTab === 'staff' && !canManageStaff(gate.role)
      ? 'dashboard'
      : (activeTab === 'broadcasts' || activeTab === 'app-update') &&
          !canPerformManagerAdminAction(gate.role)
        ? 'dashboard'
        : activeTab;

  return (
    <AdminLayout
      uid={user!.uid}
      adminEmail={gate.email}
      adminRole={gate.role}
      activeTab={effectiveTab}
      onSelectTab={handleSelectTab}
      onLogout={() => void handleAdminLogout()}
      onIdleTimeout={handleIdleTimeout}
    >
      {effectiveTab === 'dashboard' && (
        <AdminDashboardTab
          onOpenMess={(messId) => {
            setDeepMessId(messId);
            handleSelectTab('messes');
          }}
          onOpenUser={(uid) => {
            setDeepUserId(uid);
            handleSelectTab('users');
          }}
        />
      )}

      {effectiveTab === 'messes' && (
        <AdminMessesTab
          actorUid={user!.uid}
          actorEmail={gate.email}
          adminRole={gate.role}
          initialSelectedMessId={deepMessId}
          onClearInitialSelection={() => setDeepMessId(null)}
        />
      )}

      {effectiveTab === 'users' && (
        <AdminUsersTab
          actorUid={user!.uid}
          actorEmail={gate.email}
          adminRole={gate.role}
          initialSelectedUid={deepUserId}
          onClearInitialSelection={() => setDeepUserId(null)}
        />
      )}

      {effectiveTab === 'to-let' && (
        <AdminToLetTab
          actorUid={user!.uid}
          actorEmail={gate.email}
          adminRole={gate.role}
        />
      )}

      {effectiveTab === 'broadcasts' &&
        canPerformManagerAdminAction(gate.role) && (
          <AdminBroadcastsTab
            actorUid={user!.uid}
            actorEmail={gate.email}
          />
        )}

      {effectiveTab === 'app-update' &&
        canPerformManagerAdminAction(gate.role) && (
          <AdminAppUpdateTab actorEmail={gate.email} />
        )}

      {effectiveTab === 'staff' && canManageStaff(gate.role) && (
        <AdminStaffTab actorEmail={gate.email} />
      )}

      {effectiveTab === 'system' && <AdminSystemTab />}
    </AdminLayout>
  );
};
