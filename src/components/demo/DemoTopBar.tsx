import React, { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Eye, LogOut, ShieldCheck, User } from 'lucide-react';
import { usePreferences } from '../../contexts/PreferencesContext';
import { useToast } from '../../contexts/ToastContext';
import {
  DEMO_NOTICE_LINE_BN,
  DEMO_NOTICE_LINE_EN,
  getDemoRole,
  isDemoMode,
  setDemoMode,
  setDemoRole,
  subscribeDemoState,
  type DemoStateSnapshot,
} from '../../lib/demoState';
import { resetDemoFirestoreStore } from '../../lib/demoFirestoreDb';

export const DemoTopBar: React.FC = () => {
  const [demo, setDemo] = useState<DemoStateSnapshot>(() => ({
    active: isDemoMode(),
    role: getDemoRole(),
  }));
  const { lang } = usePreferences();
  const { showToast } = useToast();
  const navigate = useNavigate();

  useEffect(() => {
    setDemo({ active: isDemoMode(), role: getDemoRole() });
    return subscribeDemoState((snap) => setDemo(snap));
  }, []);

  if (!demo.active) return null;

  const bn = lang !== 'en';
  const noticeLine = bn ? DEMO_NOTICE_LINE_BN : DEMO_NOTICE_LINE_EN;

  const handleRoleSwitch = (nextRole: 'manager' | 'member') => {
    if (demo.role === nextRole) return;
    setDemoRole(nextRole);
    showToast(
      nextRole === 'manager'
        ? bn
          ? 'ডেমো ম্যানেজার ভিউ চালু হয়েছে'
          : 'Switched to demo Manager view'
        : bn
          ? 'ডেমো সদস্য ভিউ চালু হয়েছে'
          : 'Switched to demo Member view',
      'success'
    );
  };

  const handleExit = () => {
    setDemoMode(false);
    resetDemoFirestoreStore();
    navigate('/', { replace: true });
  };

  return (
    <div
      role="region"
      aria-label={bn ? 'ডেমো মোড বার' : 'Demo mode bar'}
      className="fixed left-0 right-0 z-[55] h-[44px] bg-[#063D27] text-white border-b border-white/15 shadow-sm"
      style={{ top: 'var(--env-bar-height, 0px)' }}
    >
      <div className="h-full max-w-[1440px] mx-auto px-2 sm:px-4 flex items-center justify-between gap-1.5 sm:gap-3">
        {/* Left: Demo badge + honest notice (desktop) */}
        <div className="flex items-center gap-2 min-w-0 shrink">
          <span className="inline-flex items-center gap-1 rounded-md bg-[#F97316] text-white px-1.5 sm:px-2 py-0.5 text-[10.5px] sm:text-[11px] font-extrabold whitespace-nowrap shrink-0">
            <Eye className="w-3 h-3 shrink-0" />
            <span>{bn ? 'ডেমো মোড' : 'Demo'}</span>
          </span>
          <span className="hidden md:inline text-[11.5px] font-medium text-emerald-100/90 truncate">
            {noticeLine}
          </span>
        </div>

        {/* Center: Manager / Member instant switch */}
        <div
          role="group"
          aria-label={bn ? 'ডেমো ভূমিকা বদলান' : 'Switch demo role'}
          className="inline-flex items-center rounded-lg bg-white/10 p-0.5 border border-white/15 shrink-0"
        >
          <button
            type="button"
            onClick={() => handleRoleSwitch('manager')}
            aria-pressed={demo.role === 'manager'}
            className={`min-h-[30px] px-2 sm:px-2.5 rounded-md text-[11px] sm:text-xs font-bold inline-flex items-center gap-1 whitespace-nowrap transition-colors cursor-pointer ${
              demo.role === 'manager'
                ? 'bg-white text-[#063D27] shadow-xs'
                : 'text-emerald-100 hover:text-white'
            }`}
          >
            <ShieldCheck className="w-3 h-3 shrink-0 hidden sm:inline" />
            <span>{bn ? 'ম্যানেজার' : 'Manager'}</span>
          </button>
          <button
            type="button"
            onClick={() => handleRoleSwitch('member')}
            aria-pressed={demo.role === 'member'}
            className={`min-h-[30px] px-2 sm:px-2.5 rounded-md text-[11px] sm:text-xs font-bold inline-flex items-center gap-1 whitespace-nowrap transition-colors cursor-pointer ${
              demo.role === 'member'
                ? 'bg-white text-[#063D27] shadow-xs'
                : 'text-emerald-100 hover:text-white'
            }`}
          >
            <User className="w-3 h-3 shrink-0 hidden sm:inline" />
            <span>{bn ? 'সদস্য' : 'Member'}</span>
          </button>
        </div>

        {/* Right: Exit to landing */}
        <button
          type="button"
          onClick={handleExit}
          className="min-h-[30px] px-2 sm:px-3 rounded-lg bg-white/12 hover:bg-white/22 border border-white/20 text-white text-[11px] sm:text-xs font-bold inline-flex items-center gap-1 whitespace-nowrap shrink-0 transition-colors cursor-pointer"
        >
          <LogOut className="w-3.5 h-3.5 shrink-0" />
          <span className="hidden sm:inline">{bn ? 'ডেমো থেকে বের হোন' : 'Exit Demo'}</span>
          <span className="sm:hidden">{bn ? 'বের হোন' : 'Exit'}</span>
        </button>
      </div>
    </div>
  );
};
