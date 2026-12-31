/**
 * Lightweight, zero-dependency singleton tracking whether the app is currently
 * running inside the client-only Demo Mode (/demo).
 *
 * Hard guarantee: Demo mode never signs into Firebase Auth, never touches real
 * Firestore collections, and resets completely to seed data on exit or reload.
 */

export type DemoRole = 'manager' | 'member';

export const DEMO_MESS_ID = 'demo-mess-1';
export const DEMO_MANAGER_UID = 'demo-mgr-rahim';
export const DEMO_MEMBER_UID = 'demo-mem-karim';
export const DEMO_NOTICE_LINE_BN = 'ডেমো — পরিবর্তন সংরক্ষিত হবে না';
export const DEMO_NOTICE_LINE_EN = 'Demo — changes are not saved';

export interface DemoStateSnapshot {
  active: boolean;
  role: DemoRole;
}

type DemoListener = (state: DemoStateSnapshot) => void;

let active = false;
let role: DemoRole = 'manager';
const listeners = new Set<DemoListener>();

function emit(): void {
  const snap: DemoStateSnapshot = { active, role };
  listeners.forEach((cb) => {
    try {
      cb(snap);
    } catch {
      // Ignore subscriber errors
    }
  });
}

export function isDemoMode(): boolean {
  return active;
}

export function getDemoRole(): DemoRole {
  return role;
}

export function getDemoUid(explicitRole: DemoRole = role): string {
  return explicitRole === 'manager' ? DEMO_MANAGER_UID : DEMO_MEMBER_UID;
}

export function setDemoMode(nextActive: boolean, nextRole?: DemoRole): void {
  const resolvedRole = nextRole ?? (nextActive ? role : 'manager');
  if (active === nextActive && role === resolvedRole) return;
  active = nextActive;
  role = resolvedRole;
  if (typeof document !== 'undefined') {
    document.documentElement.style.setProperty(
      '--demo-bar-height',
      nextActive ? '44px' : '0px'
    );
  }
  emit();
}

export function setDemoRole(nextRole: DemoRole): void {
  if (role === nextRole) return;
  role = nextRole;
  emit();
}

export function subscribeDemoState(cb: DemoListener): () => void {
  listeners.add(cb);
  return () => {
    listeners.delete(cb);
  };
}

/**
 * Maps an internal app path (e.g. "/app/bazar") to its /demo equivalent.
 */
export function toDemoPath(pathname: string): string {
  if (pathname === '/app' || pathname === '/app/' || pathname === '/app/home') {
    return '/demo';
  }
  if (pathname.startsWith('/app/')) {
    return `/demo/${pathname.slice('/app/'.length)}`;
  }
  return pathname;
}

/**
 * Actions/routes that must never execute real-world side effects inside demo mode.
 */
export function isDemoBlockedPath(pathname: string): boolean {
  const p = pathname.toLowerCase();
  return (
    p.startsWith('/admin') ||
    p.startsWith('/join/') ||
    p === '/app/create-mess' ||
    p === '/demo/create-mess' ||
    p === '/app/join' ||
    p === '/demo/join' ||
    p.startsWith('/app/to-let') ||
    p.startsWith('/demo/to-let') ||
    p.startsWith('/app/feed') ||
    p.startsWith('/demo/feed') ||
    p.startsWith('/feed')
  );
}
