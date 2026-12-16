import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { useAuth } from './AuthContext';
import {
  fetchMessMembers,
  fetchMessRooms,
  fetchUserMesses,
  reconcileClaimedMemberOpenRecords,
  touchMessLastActivity,
  type MessMember,
  type MessRoom,
  type MessWithRole,
} from '../lib/messService';
import type { MonthRecord } from '../lib/monthCloseEngine';
import {
  getCachedMessMonths,
  subscribeMessMonths,
} from '../lib/monthCloseService';
import { updateUserLastMessId } from '../lib/userProfile';
import {
  EMPTY_PLAN_LEAVE_CONTEXT,
  setLivePlanLeaveContext,
  type PlanLeaveContext,
} from '../lib/planLeaveFineEngine';
import { subscribePlanLeaveFine } from '../lib/planLeaveFineService';

interface MessContextValue {
  messes: MessWithRole[];
  selectedMess: MessWithRole | null;
  members: MessMember[];
  rooms: MessRoom[];
  monthsByKey: Map<string, MonthRecord>;
  /** Prompt 23 standing plans / leaves / fines of the selected mess */
  planLeave: PlanLeaveContext;
  messesLoading: boolean;
  membersLoading: boolean;
  roomsLoading: boolean;
  selectMess: (messId: string) => Promise<void>;
  refreshMesses: (preferMessId?: string) => Promise<MessWithRole[]>;
  refreshMembers: (messId?: string) => Promise<void>;
  refreshRooms: (messId?: string) => Promise<void>;
  patchLocalMess: (messId: string, patch: Partial<MessWithRole>) => void;
}

const MessContext = createContext<MessContextValue | null>(null);

function getLocalLastMessKey(uid: string): string {
  return `mm_last_mess_${uid}`;
}

function readLocalLastMessId(uid: string): string | null {
  try {
    return localStorage.getItem(getLocalLastMessKey(uid));
  } catch {
    return null;
  }
}

function writeLocalLastMessId(uid: string, messId: string | null) {
  try {
    if (messId) {
      localStorage.setItem(getLocalLastMessKey(uid), messId);
    } else {
      localStorage.removeItem(getLocalLastMessKey(uid));
    }
  } catch {
    // Ignore storage restriction
  }
}

function getUrlMessParam(): string | null {
  if (typeof window === 'undefined') return null;
  const params = new URLSearchParams(window.location.search);
  return params.get('mess');
}

export const MessProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { user, profile, authReady, profileLoaded, updateLocalLastMessId } = useAuth();
  const [messes, setMesses] = useState<MessWithRole[]>([]);
  const [selectedMessId, setSelectedMessId] = useState<string | null>(null);
  const [members, setMembers] = useState<MessMember[]>([]);
  const [rooms, setRooms] = useState<MessRoom[]>([]);
  const [monthsByKey, setMonthsByKey] = useState<Map<string, MonthRecord>>(
    () => new Map()
  );
  const [planLeave, setPlanLeave] = useState<PlanLeaveContext>(
    EMPTY_PLAN_LEAVE_CONTEXT
  );
  const [messesLoading, setMessesLoading] = useState<boolean>(true);
  // UID whose mess list has resolved at least once (prevents the no-mess
  // onboarding flash between sign-in and the first mess fetch).
  const [messesResolvedForUid, setMessesResolvedForUid] = useState<string | null>(
    null
  );
  const [membersLoading, setMembersLoading] = useState<boolean>(false);
  const [roomsLoading, setRoomsLoading] = useState<boolean>(false);

  const uid = user?.uid ?? null;
  const profileLastMessId = profile?.lastMessId;

  const chooseMessId = useCallback(
    (list: MessWithRole[], explicitPrefer?: string): string | null => {
      if (list.length === 0) return null;
      const validIds = new Set(list.map((m) => m.id));

      if (explicitPrefer && validIds.has(explicitPrefer)) {
        return explicitPrefer;
      }

      const urlMess = getUrlMessParam();
      if (urlMess && validIds.has(urlMess)) {
        return urlMess;
      }

      if (profileLastMessId && validIds.has(profileLastMessId)) {
        return profileLastMessId;
      }

      if (uid) {
        const localSaved = readLocalLastMessId(uid);
        if (localSaved && validIds.has(localSaved)) {
          return localSaved;
        }
      }

      return list[0].id;
    },
    [profileLastMessId, uid]
  );

  const persistSelectedMess = useCallback(
    async (targetUid: string, messId: string | null) => {
      writeLocalLastMessId(targetUid, messId);
      updateLocalLastMessId(messId ?? undefined);
      try {
        await updateUserLastMessId(targetUid, messId);
      } catch (err) {
        console.error('Failed to persist lastMessId:', err);
      }
    },
    [updateLocalLastMessId]
  );

  const refreshMesses = useCallback(
    async (preferMessId?: string): Promise<MessWithRole[]> => {
      if (!uid) {
        setMesses([]);
        setSelectedMessId(null);
        setMembers([]);
        setRooms([]);
        setMessesLoading(false);
        return [];
      }

      setMessesLoading(true);
      try {
        const list = await fetchUserMesses(uid);
        setMesses(list);
        const chosen = chooseMessId(list, preferMessId);
        setSelectedMessId(chosen);

        if (chosen) {
          writeLocalLastMessId(uid, chosen);
          if (chosen !== profileLastMessId) {
            void persistSelectedMess(uid, chosen);
          }
        }
        // Empty list may be a partial/failed read — never clear saved
        // lastMessId here; it is only replaced when a mess is chosen.

        return list;
      } catch (err) {
        // Transient fetch error must not flash onboarding or clear the
        // saved selected mess — keep previous state (Prompt 22).
        console.error('Failed to load user messes:', err);
        return [];
      } finally {
        setMessesLoading(false);
        setMessesResolvedForUid(uid);
      }
    },
    [uid, chooseMessId, profileLastMessId, persistSelectedMess]
  );

  useEffect(() => {
    if (!authReady) return;
    if (!uid) {
      setMesses([]);
      setSelectedMessId(null);
      setMembers([]);
      setRooms([]);
      setMessesLoading(false);
      return;
    }
    if (!profileLoaded) return;
    void refreshMesses();
  }, [authReady, uid, profileLoaded, refreshMesses]);

  const refreshMembers = useCallback(
    async (targetMessId?: string) => {
      const idToFetch = targetMessId ?? selectedMessId;
      if (!uid || !idToFetch) {
        setMembers([]);
        setMembersLoading(false);
        return;
      }
      setMembersLoading(true);
      try {
        const list = await fetchMessMembers(idToFetch);
        setMembers(list);
      } catch (err) {
        console.error('Failed to load mess members:', err);
        setMembers([]);
      } finally {
        setMembersLoading(false);
      }
    },
    [uid, selectedMessId]
  );

  const refreshRooms = useCallback(
    async (targetMessId?: string) => {
      const idToFetch = targetMessId ?? selectedMessId;
      if (!uid || !idToFetch) {
        setRooms([]);
        setRoomsLoading(false);
        return;
      }
      setRoomsLoading(true);
      try {
        const list = await fetchMessRooms(idToFetch);
        setRooms(list);
      } catch (err) {
        console.error('Failed to load mess rooms:', err);
        setRooms([]);
      } finally {
        setRoomsLoading(false);
      }
    },
    [uid, selectedMessId]
  );

  // Load members, rooms, and subscribe live to closed/open months whenever selectedMessId changes
  useEffect(() => {
    if (!uid || !selectedMessId) {
      setMembers([]);
      setRooms([]);
      setMonthsByKey(new Map());
      return;
    }
    void refreshMembers(selectedMessId);
    void refreshRooms(selectedMessId);
    setMonthsByKey(getCachedMessMonths(selectedMessId));
    const unsubMonths = subscribeMessMonths(selectedMessId, (map) => {
      setMonthsByKey(map);
    });
    return () => {
      unsubMonths();
    };
  }, [uid, selectedMessId, refreshMembers, refreshRooms]);

  // Prompt 23: live standing plans / leaves / fines for the selected mess.
  // The registry is cleared first so a previous mess's data can never leak
  // into this mess's meal/হিসাব resolution.
  const selectedLeaveFixedCost = messes.find((m) => m.id === selectedMessId)
    ?.mealSettings.leaveFixedCost;
  useEffect(() => {
    if (!uid || !selectedMessId) {
      setLivePlanLeaveContext(null);
      setPlanLeave(EMPTY_PLAN_LEAVE_CONTEXT);
      return;
    }
    setLivePlanLeaveContext(null);
    setPlanLeave({ ...EMPTY_PLAN_LEAVE_CONTEXT, messId: selectedMessId });
    const unsub = subscribePlanLeaveFine(selectedMessId, (data) => {
      const ctx: PlanLeaveContext = {
        messId: selectedMessId,
        plans: data.plans,
        leaves: data.leaves,
        fines: data.fines,
        leaveFixedCost: selectedLeaveFixedCost ?? 'count',
        ready: data.ready,
      };
      setLivePlanLeaveContext(ctx);
      setPlanLeave(ctx);
    }, () => {
      // Never block হিসাব forever if plan/leave/fine cannot load
      // (e.g. rules not deployed yet): fall back to empty, ready.
      const ctx: PlanLeaveContext = {
        ...EMPTY_PLAN_LEAVE_CONTEXT,
        messId: selectedMessId,
        leaveFixedCost: selectedLeaveFixedCost ?? 'count',
        ready: true,
      };
      setLivePlanLeaveContext(ctx);
      setPlanLeave(ctx);
    });
    return () => {
      unsub();
      setLivePlanLeaveContext(null);
    };
  }, [uid, selectedMessId, selectedLeaveFixedCost]);

  const selectMess = useCallback(
    async (messId: string) => {
      if (!uid) return;
      const exists = messes.some((m) => m.id === messId);
      if (!exists) return;
      setSelectedMessId(messId);
      await persistSelectedMess(uid, messId);
    },
    [uid, messes, persistSelectedMess]
  );

  const patchLocalMess = useCallback((messId: string, patch: Partial<MessWithRole>) => {
    setMesses((prev) =>
      prev.map((item) => (item.id === messId ? { ...item, ...patch } : item))
    );
  }, []);

  const selectedMess = useMemo(
    () => messes.find((m) => m.id === selectedMessId) ?? null,
    [messes, selectedMessId]
  );

  // Best-effort mess & manager activity heartbeat (used for 30-day inactivity check)
  useEffect(() => {
    if (!uid || !selectedMess || selectedMess.myStatus !== 'active' || selectedMess.deactivated) {
      return;
    }
    if (typeof navigator !== 'undefined' && !navigator.onLine) return;
    void touchMessLastActivity(selectedMess.id, selectedMess.myRole === 'manager');
  }, [uid, selectedMess?.id, selectedMess?.myStatus, selectedMess?.myRole, selectedMess?.deactivated]);

  // Best-effort manager background reconciliation of open-month records after an offline member claims an account
  const reconciledSignaturesRef = useRef<Set<string>>(new Set());
  useEffect(() => {
    if (!uid || !selectedMess || selectedMess.myRole !== 'manager' || selectedMess.myStatus !== 'active' || selectedMess.deactivated) {
      return;
    }
    if (typeof navigator !== 'undefined' && !navigator.onLine) return;
    const claimed = members.filter((m) => Boolean(m.previousMemberId));
    if (claimed.length === 0) return;

    const sig = `${selectedMess.id}:${claimed.map((c) => `${c.previousMemberId}->${c.id}`).sort().join(',')}`;
    if (reconciledSignaturesRef.current.has(sig)) return;
    reconciledSignaturesRef.current.add(sig);

    void reconcileClaimedMemberOpenRecords({
      messId: selectedMess.id,
      monthStartDay: selectedMess.monthStartDay,
      members,
      monthsByKey,
      dutySettings: selectedMess.dutySettings,
      managerUid: uid,
    });
  }, [uid, selectedMess, members, monthsByKey]);

  const value = useMemo<MessContextValue>(
    () => ({
      messes,
      selectedMess,
      members,
      rooms,
      monthsByKey,
      planLeave,
      messesLoading: messesLoading || Boolean(uid && messesResolvedForUid !== uid),
      membersLoading,
      roomsLoading,
      selectMess,
      refreshMesses,
      refreshMembers,
      refreshRooms,
      patchLocalMess,
    }),
    [
      messes,
      selectedMess,
      members,
      rooms,
      monthsByKey,
      planLeave,
      messesLoading,
      messesResolvedForUid,
      uid,
      membersLoading,
      roomsLoading,
      selectMess,
      refreshMesses,
      refreshMembers,
      refreshRooms,
      patchLocalMess,
    ]
  );

  return <MessContext.Provider value={value}>{children}</MessContext.Provider>;
};

export function useMess(): MessContextValue {
  const ctx = useContext(MessContext);
  if (!ctx) {
    throw new Error('useMess must be used inside MessProvider');
  }
  return ctx;
}
