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
import { isDemoMode } from '../lib/demoState';
import {
  EMPTY_PLAN_LEAVE_CONTEXT,
  setLivePlanLeaveContext,
  type PlanLeaveContext,
} from '../lib/planLeaveFineEngine';
import { subscribePlanLeaveFine } from '../lib/planLeaveFineService';
import type { MembershipPeriodRecord } from '../lib/membershipPeriodEngine';
import {
  applyPrimaryMessSelection,
  fetchUserMembershipPeriods,
  syncLegacyMembershipsOnLogin,
  type PrimaryMessSelectionResult,
} from '../lib/membershipPeriodService';

interface MessContextValue {
  messes: MessWithRole[];
  /** Exactly one active mess when compliant; null if none or pending primary pick */
  activeMess: MessWithRole | null;
  /** Legacy/past messes where membership is left/read-only */
  archivedMesses: MessWithRole[];
  /** Legacy accounts with >1 active membership must pick one primary mess */
  needsPrimarySelection: boolean;
  multiActiveMesses: MessWithRole[];
  membershipPeriods: MembershipPeriodRecord[];
  selectedMess: MessWithRole | null;
  members: MessMember[];
  rooms: MessRoom[];
  monthsByKey: Map<string, MonthRecord>;
  /** Prompt 23 standing plans / leaves / fines of the selected mess */
  planLeave: PlanLeaveContext;
  messesLoading: boolean;
  messesError: string | null;
  membersLoading: boolean;
  membersReady: boolean;
  roomsLoading: boolean;
  selectMess: (messId: string) => Promise<void>;
  refreshMesses: (preferMessId?: string) => Promise<MessWithRole[]>;
  refreshMembers: (messId?: string) => Promise<void>;
  refreshRooms: (messId?: string) => Promise<void>;
  refreshPeriods: () => Promise<void>;
  resolvePrimaryMess: (primaryMess: MessWithRole) => Promise<PrimaryMessSelectionResult>;
  patchLocalMess: (messId: string, patch: Partial<MessWithRole>) => void;
  upsertLocalMess: (mess: MessWithRole) => void;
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
  const {
    user,
    profile,
    authReady,
    profileLoaded,
    updateLocalLastMessId,
    updateLocalActiveMessId,
  } = useAuth();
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
  const [messesError, setMessesError] = useState<string | null>(null);
  const [membershipPeriods, setMembershipPeriods] = useState<MembershipPeriodRecord[]>([]);
  const [needsPrimarySelection, setNeedsPrimarySelection] = useState<boolean>(false);
  // UID whose mess list has resolved at least once (prevents the no-mess
  // onboarding flash between sign-in and the first mess fetch).
  const [messesResolvedForUid, setMessesResolvedForUid] = useState<string | null>(
    null
  );
  const [membersLoading, setMembersLoading] = useState<boolean>(false);
  const [membersResolvedForMessId, setMembersResolvedForMessId] = useState<string | null>(
    null
  );
  const [roomsLoading, setRoomsLoading] = useState<boolean>(false);
  const selectedMessIdRef = useRef<string | null>(null);
  selectedMessIdRef.current = selectedMessId;

  const uid = user?.uid ?? null;
  const profileLastMessIdRef = useRef<string | undefined>(profile?.lastMessId);
  const profileActiveMessIdRef = useRef<string | undefined>(profile?.activeMessId);
  const profileLangRef = useRef<'bn' | 'en'>(profile?.language === 'en' ? 'en' : 'bn');
  useEffect(() => {
    profileLastMessIdRef.current = profile?.lastMessId;
    profileActiveMessIdRef.current = profile?.activeMessId;
    profileLangRef.current = profile?.language === 'en' ? 'en' : 'bn';
  }, [profile?.lastMessId, profile?.activeMessId, profile?.language]);

  const chooseMessId = useCallback(
    (list: MessWithRole[], explicitPrefer?: string): string | null => {
      if (list.length === 0) return null;
      // Prompt 51: Old (left) messes are read-only history only — never auto-select or switch back.
      const activeList = list.filter((m) => m.myStatus === 'active' && !m.closed);
      if (activeList.length === 0) return null;
      const activeIds = new Set(activeList.map((m) => m.id));

      if (explicitPrefer && activeIds.has(explicitPrefer)) {
        return explicitPrefer;
      }

      const urlMess = getUrlMessParam();
      if (urlMess && activeIds.has(urlMess)) {
        return urlMess;
      }

      const activeFromProfile = profileActiveMessIdRef.current;
      if (activeFromProfile && activeIds.has(activeFromProfile)) {
        return activeFromProfile;
      }

      const lastFromProfile = profileLastMessIdRef.current;
      if (lastFromProfile && activeIds.has(lastFromProfile)) {
        return lastFromProfile;
      }

      if (uid) {
        const localSaved = readLocalLastMessId(uid);
        if (localSaved && activeIds.has(localSaved)) {
          return localSaved;
        }
      }

      return activeList[0].id;
    },
    [uid]
  );

  const persistSelectedMess = useCallback(
    async (targetUid: string, messId: string | null) => {
      if (isDemoMode()) return;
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
        setMembersResolvedForMessId(null);
        setRooms([]);
        setMessesError(null);
        setMessesLoading(false);
        return [];
      }

      setMessesLoading(true);
      setMessesError(null);
      try {
        const fallbackIds = [
          preferMessId,
          getUrlMessParam(),
          profileActiveMessIdRef.current,
          profileLastMessIdRef.current,
          readLocalLastMessId(uid),
        ];
        const rawList = await fetchUserMesses(uid, fallbackIds);
        const dedupedById = new Map<string, MessWithRole>();
        for (const item of rawList) {
          if (item?.id && !dedupedById.has(item.id)) {
            dedupedById.set(item.id, item);
          }
        }
        const list = Array.from(dedupedById.values());
        setMesses(list);
        setMessesError(null);
        const chosen = chooseMessId(list, preferMessId);
        if (!chosen || chosen !== selectedMessIdRef.current) {
          setMembersResolvedForMessId(null);
        }
        setSelectedMessId(chosen);

        if (chosen && !isDemoMode()) {
          writeLocalLastMessId(uid, chosen);
          if (chosen !== profileLastMessIdRef.current) {
            profileLastMessIdRef.current = chosen;
            void persistSelectedMess(uid, chosen);
          }
        }

        // Sync membershipPeriods & one-active-mess lock (Prompt 33) — skip in demo mode
        if (isDemoMode()) {
          setNeedsPrimarySelection(false);
          setMembershipPeriods([]);
        } else {
          void syncLegacyMembershipsOnLogin({
            uid,
            messes: list,
            currentProfileActiveMessId: profileActiveMessIdRef.current,
          })
            .then((res) => {
              setNeedsPrimarySelection(res.needsPrimarySelection);
              setMembershipPeriods(res.periods);
            })
            .catch(() => {});
        }

        return list;
      } catch (err) {
        // Transient fetch error must not flash onboarding or clear the
        // saved selected mess — keep previous state and surface retry UI.
        console.error('Failed to load user messes:', err);
        setMessesError(
          profileLangRef.current === 'en'
            ? 'Could not load your mess right now. Please check your connection and try again.'
            : 'এই মুহূর্তে আপনার মেসের তথ্য লোড করা যায়নি। ইন্টারনেট সংযোগ দেখে আবার চেষ্টা করুন।'
        );
        return [];
      } finally {
        setMessesLoading(false);
        setMessesResolvedForUid(uid);
      }
    },
    [uid, chooseMessId, persistSelectedMess]
  );

  useEffect(() => {
    if (!authReady) return;
    if (!uid) {
      setMesses([]);
      setSelectedMessId(null);
      setMembers([]);
      setMembersResolvedForMessId(null);
      setRooms([]);
      setMessesError(null);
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
        setMembersResolvedForMessId(null);
        return;
      }
      setMembersLoading(true);
      try {
        const list = await fetchMessMembers(idToFetch);
        if (selectedMessIdRef.current === idToFetch || targetMessId === undefined) {
          setMembers(list);
        }
      } catch (err) {
        console.error('Failed to load mess members:', err);
        if (selectedMessIdRef.current === idToFetch || targetMessId === undefined) {
          setMembers([]);
        }
      } finally {
        setMembersLoading(false);
        if (selectedMessIdRef.current === idToFetch || !selectedMessIdRef.current) {
          setMembersResolvedForMessId(idToFetch);
        }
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
      setMembersResolvedForMessId(null);
      setRooms([]);
      setMonthsByKey(new Map());
      return;
    }
    setMembersResolvedForMessId((prev) => (prev === selectedMessId ? prev : null));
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
      // Prompt 51: Never switch back into a left/old mess. Rejoining requires
      // exiting the current active mess and applying via QR/invite link.
      const target = messes.find((m) => m.id === messId);
      if (!target || target.myStatus !== 'active' || target.closed || target.deactivated) return;
      if (messId !== selectedMessIdRef.current) {
        setMembersResolvedForMessId(null);
      }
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

  const upsertLocalMess = useCallback(
    (mess: MessWithRole) => {
      setMesses((prev) => {
        const exists = prev.some((item) => item.id === mess.id);
        return exists
          ? prev.map((item) => (item.id === mess.id ? { ...item, ...mess } : item))
          : [mess, ...prev];
      });
      setSelectedMessId(mess.id);
      setMessesError(null);
      if (uid) {
        writeLocalLastMessId(uid, mess.id);
        profileLastMessIdRef.current = mess.id;
        profileActiveMessIdRef.current = mess.id;
        setMessesResolvedForUid(uid);
        updateLocalLastMessId(mess.id);
      }
    },
    [uid, updateLocalLastMessId]
  );

  const selectedMess = useMemo(
    () => messes.find((m) => m.id === selectedMessId) ?? null,
    [messes, selectedMessId]
  );

  // Best-effort mess & manager activity heartbeat (used for 30-day inactivity check)
  useEffect(() => {
    if (isDemoMode()) return;
    if (!uid || !selectedMess || selectedMess.myStatus !== 'active' || selectedMess.deactivated) {
      return;
    }
    if (typeof navigator !== 'undefined' && !navigator.onLine) return;
    void touchMessLastActivity(selectedMess.id, selectedMess.myRole === 'manager');
  }, [uid, selectedMess?.id, selectedMess?.myStatus, selectedMess?.myRole, selectedMess?.deactivated]);

  // Best-effort manager background reconciliation of open-month records after an offline member claims an account
  const reconciledSignaturesRef = useRef<Set<string>>(new Set());
  useEffect(() => {
    if (isDemoMode()) return;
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

  const multiActiveMesses = useMemo(
    () => messes.filter((m) => m.myStatus === 'active' && !m.closed && !m.deactivated),
    [messes]
  );

  const activeMess = useMemo(
    () => (multiActiveMesses.length === 1 ? multiActiveMesses[0] : multiActiveMesses[0] ?? null),
    [multiActiveMesses]
  );

  const archivedMesses = useMemo(
    () => messes.filter((m) => m.myStatus === 'left' || m.closed === true),
    [messes]
  );

  const refreshPeriods = useCallback(async () => {
    if (!uid) {
      setMembershipPeriods([]);
      return;
    }
    const items = await fetchUserMembershipPeriods(uid);
    setMembershipPeriods(items);
  }, [uid]);

  const resolvePrimaryMess = useCallback(
    async (primaryMess: MessWithRole): Promise<PrimaryMessSelectionResult> => {
      if (!uid) {
        return { archivedCount: 0, emptyDuplicateCount: 0, preservedDataCount: 0 };
      }
      const result = await applyPrimaryMessSelection({
        uid,
        primaryMess,
        allActiveMesses: multiActiveMesses,
      });

      // Immediately update local refs, auth profile, and mess statuses so
      // refreshMesses never sees a stale activeMessId or re-opens the modal.
      profileActiveMessIdRef.current = primaryMess.id;
      profileLastMessIdRef.current = primaryMess.id;
      writeLocalLastMessId(uid, primaryMess.id);
      updateLocalActiveMessId(primaryMess.id);
      updateLocalLastMessId(primaryMess.id);
      setNeedsPrimarySelection(false);
      setSelectedMessId(primaryMess.id);
      setMesses((prev) =>
        prev.map((m) =>
          m.id === primaryMess.id
            ? { ...m, myStatus: 'active' }
            : m.myStatus === 'active'
              ? { ...m, myStatus: 'left', closed: (m.memberCount ?? 1) <= 1 && m.myRole === 'manager' ? true : m.closed }
              : m
        )
      );

      await refreshMesses(primaryMess.id);
      return result;
    },
    [uid, multiActiveMesses, refreshMesses, updateLocalActiveMessId, updateLocalLastMessId]
  );

  const value = useMemo<MessContextValue>(
    () => ({
      messes,
      activeMess,
      archivedMesses,
      needsPrimarySelection,
      multiActiveMesses,
      membershipPeriods,
      selectedMess,
      members,
      rooms,
      monthsByKey,
      planLeave,
      messesLoading: messesLoading || Boolean(uid && messesResolvedForUid !== uid),
      messesError,
      membersLoading,
      membersReady:
        !uid ||
        (!messesLoading &&
          !(uid && messesResolvedForUid !== uid) &&
          (!selectedMessId || membersResolvedForMessId === selectedMessId)),
      roomsLoading,
      selectMess,
      refreshMesses,
      refreshMembers,
      refreshRooms,
      refreshPeriods,
      resolvePrimaryMess,
      patchLocalMess,
      upsertLocalMess,
    }),
    [
      messes,
      activeMess,
      archivedMesses,
      needsPrimarySelection,
      multiActiveMesses,
      membershipPeriods,
      selectedMess,
      members,
      rooms,
      monthsByKey,
      planLeave,
      messesLoading,
      messesError,
      messesResolvedForUid,
      membersResolvedForMessId,
      selectedMessId,
      uid,
      membersLoading,
      roomsLoading,
      selectMess,
      refreshMesses,
      refreshMembers,
      refreshRooms,
      refreshPeriods,
      resolvePrimaryMess,
      patchLocalMess,
      upsertLocalMess,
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
