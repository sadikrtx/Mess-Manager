import {
  collection,
  doc,
  getDoc,
  getDocFromServer,
  getDocs,
  limit,
  query,
  serverTimestamp,
  Timestamp,
  updateDoc,
  where,
  writeBatch,
  type WriteBatch,
} from 'firebase/firestore';
import { db } from './firebase';
import { getTodayDhakaYMD, isValidYMD } from './dateUtils';
import {
  buildMembershipPeriodId,
  canArchiveMessDuringPrimarySelection,
  classifyLegacyMemberships,
  OneActiveMessError,
  resolveEffectivePeriodRole,
  sortMembershipPeriods,
  type MembershipPeriodRecord,
  type MembershipPeriodRole,
} from './membershipPeriodEngine';
import type { MessWithRole } from './messService';

function randomNonce(): string {
  const chars = 'abcdefghijklmnopqrstuvwxyz0123456789';
  let out = '';
  for (let i = 0; i < 8; i++) {
    out += chars[Math.floor(Math.random() * chars.length)];
  }
  return out;
}

function tsToMs(val: unknown): number {
  if (val instanceof Timestamp) return val.toMillis();
  if (typeof val === 'number' && Number.isFinite(val)) return val;
  return 0;
}

function normalizePeriodDoc(
  id: string,
  data: Record<string, unknown>
): MembershipPeriodRecord | null {
  const userId = typeof data.userId === 'string' ? data.userId : '';
  const messId = typeof data.messId === 'string' ? data.messId : '';
  if (!userId || !messId) return null;
  const roleRaw = data.role;
  const role: MembershipPeriodRole =
    roleRaw === 'manager' || roleRaw === 'co-manager' ? roleRaw : 'member';
  const status = data.status === 'left' ? 'left' : 'active';
  const joinDate =
    typeof data.joinDate === 'string' && isValidYMD(data.joinDate)
      ? data.joinDate
      : getTodayDhakaYMD();
  const leaveDate =
    status === 'left' && typeof data.leaveDate === 'string' && isValidYMD(data.leaveDate)
      ? data.leaveDate
      : status === 'left'
        ? joinDate
        : null;
  return {
    id,
    userId,
    messId,
    messName: typeof data.messName === 'string' ? data.messName : '',
    area: typeof data.area === 'string' ? data.area : '',
    role,
    joinDate,
    leaveDate,
    status,
    createdAtMs: tsToMs(data.createdAt),
    updatedAtMs: tsToMs(data.updatedAt),
  };
}

export async function fetchUserMembershipPeriods(
  uid: string
): Promise<MembershipPeriodRecord[]> {
  if (!uid) return [];
  try {
    const snap = await getDocs(
      query(collection(db, 'users', uid, 'membershipPeriods'), limit(100))
    );
    const items = snap.docs
      .map((d) => normalizePeriodDoc(d.id, d.data() as Record<string, unknown>))
      .filter((x): x is MembershipPeriodRecord => x !== null);
    return sortMembershipPeriods(items);
  } catch (err) {
    console.warn('Could not load membershipPeriods:', err);
    return [];
  }
}

export interface ActiveMessLockInfo {
  activeMessId: string | null;
  activeMessName: string | null;
}

/**
 * Checks users/{uid}.activeMessId first (authoritative lock), falling back to
 * users/{uid}/memberships for legacy un-migrated accounts.
 */
export async function fetchUserActiveMessLock(
  uid: string
): Promise<ActiveMessLockInfo> {
  if (!uid) return { activeMessId: null, activeMessName: null };

  const userRef = doc(db, 'users', uid);
  let userSnap;
  try {
    userSnap = await getDocFromServer(userRef);
  } catch {
    userSnap = await getDoc(userRef);
  }
  const userData = userSnap.exists() ? userSnap.data() : {};
  const lockedId =
    typeof userData.activeMessId === 'string' && userData.activeMessId
      ? userData.activeMessId
      : null;

  if (lockedId) {
    try {
      let memSnap;
      try {
        memSnap = await getDocFromServer(doc(db, 'messes', lockedId, 'members', uid));
      } catch {
        memSnap = await getDoc(doc(db, 'messes', lockedId, 'members', uid));
      }

      if (memSnap.exists() && memSnap.data().status !== 'left') {
        let mSnap;
        try {
          mSnap = await getDocFromServer(doc(db, 'messes', lockedId));
        } catch {
          mSnap = await getDoc(doc(db, 'messes', lockedId));
        }
        if (mSnap.exists()) {
          const mData = mSnap.data();
          if (mData.closed !== true && mData.deactivated !== true) {
            const activeMessName = String(mData.name ?? '').trim() || null;
            return { activeMessId: lockedId, activeMessName };
          }
        }
      }
      // Confirmed stale activeMessId lock (mess closed/deactivated/missing or member left/removed)
    } catch {
      // Offline or transient read failure: keep conservative lock
      return { activeMessId: lockedId, activeMessName: null };
    }
  }

  // Fallback check for legacy accounts whose activeMessId hasn't been migrated yet
  const candidateIds: string[] = [];
  const seen = new Set<string>();
  const addCandidate = (raw: unknown) => {
    if (typeof raw === 'string' && raw.trim() && !seen.has(raw.trim())) {
      seen.add(raw.trim());
      candidateIds.push(raw.trim());
    }
  };

  try {
    const memSnap = await getDocs(
      query(collection(db, 'users', uid, 'memberships'), limit(20))
    );
    for (const d of memSnap.docs) {
      addCandidate(d.data()?.messId);
      addCandidate(d.id);
    }
  } catch {
    // Non-fatal fallback: still check lastMessId pointer below
  }

  addCandidate(userData.lastMessId);

  for (const mid of candidateIds) {
    if (mid === lockedId) continue;
    try {
      const memberSnap = await getDoc(doc(db, 'messes', mid, 'members', uid));
      if (!memberSnap.exists()) continue;
      if (memberSnap.data().status !== 'left') {
        const mSnap = await getDoc(doc(db, 'messes', mid));
        if (!mSnap.exists()) continue;
        const mData = mSnap.data();
        if (mData.closed === true || mData.deactivated === true) continue;
        const name = String(mData.name ?? '').trim() || null;
        return { activeMessId: mid, activeMessName: name };
      }
    } catch {
      // Skip unreadable candidate cleanly
    }
  }

  return { activeMessId: null, activeMessName: null };
}

/**
 * Throws OneActiveMessError if the user currently holds an active membership
 * in any mess other than `allowedMessId`.
 */
export async function assertNoActiveMessForUser(
  uid: string,
  allowedMessId?: string
): Promise<void> {
  const lock = await fetchUserActiveMessLock(uid);
  if (lock.activeMessId && lock.activeMessId !== allowedMessId) {
    throw new OneActiveMessError(
      lock.activeMessId,
      lock.activeMessName ?? 'বর্তমান মেস'
    );
  }
}

/**
 * Queues creation of a NEW active membershipPeriod document inside an existing batch.
 * Never overwrites prior left periods.
 */
export function queueNewPeriodInBatch(
  batch: WriteBatch,
  params: {
    userId: string;
    messId: string;
    messName: string;
    area?: string;
    role: MembershipPeriodRole;
    joinDate: string;
    leaveDate?: string | null;
    status?: 'active' | 'left';
  }
): string {
  const cleanJoin = isValidYMD(params.joinDate) ? params.joinDate : getTodayDhakaYMD();
  const status = params.status === 'left' ? 'left' : 'active';
  const cleanLeave =
    status === 'left'
      ? params.leaveDate && isValidYMD(params.leaveDate)
        ? params.leaveDate
        : getTodayDhakaYMD()
      : null;
  const periodId = buildMembershipPeriodId(params.messId, cleanJoin, randomNonce());
  const payload: Record<string, unknown> = {
    userId: params.userId,
    messId: params.messId,
    messName: (params.messName.trim() || 'মেস').slice(0, 100),
    area: (params.area ?? '').trim().slice(0, 150),
    role: params.role,
    joinDate: cleanJoin,
    leaveDate: cleanLeave,
    status,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };
  batch.set(doc(db, 'users', params.userId, 'membershipPeriods', periodId), payload);
  return periodId;
}

/**
 * Best-effort: finds any active period for (userId, messId) and closes it with leaveDate.
 * Leaves already-closed periods completely immutable.
 */
export async function closeActivePeriodForUserMess(params: {
  userId: string;
  messId: string;
  leaveDate: string;
}): Promise<void> {
  if (!params.userId || !params.messId) return;
  const cleanLeave = isValidYMD(params.leaveDate) ? params.leaveDate : getTodayDhakaYMD();
  try {
    const snap = await getDocs(
      query(
        collection(db, 'users', params.userId, 'membershipPeriods'),
        where('messId', '==', params.messId),
        where('status', '==', 'active'),
        limit(10)
      )
    );
    if (snap.empty) return;
    const batch = writeBatch(db);
    for (const d of snap.docs) {
      batch.update(d.ref, {
        status: 'left',
        leaveDate: cleanLeave,
        updatedAt: serverTimestamp(),
      });
    }
    await batch.commit();
  } catch (err) {
    console.warn('Could not close active membershipPeriod:', err);
  }
}

/**
 * Best-effort: updates role on the active membership period for (userId, messId).
 */
export async function syncActivePeriodRole(params: {
  userId: string;
  messId: string;
  role: MembershipPeriodRole;
}): Promise<void> {
  if (!params.userId || !params.messId) return;
  try {
    const snap = await getDocs(
      query(
        collection(db, 'users', params.userId, 'membershipPeriods'),
        where('messId', '==', params.messId),
        where('status', '==', 'active'),
        limit(5)
      )
    );
    for (const d of snap.docs) {
      await updateDoc(d.ref, {
        role: params.role,
        updatedAt: serverTimestamp(),
      });
    }
  } catch (err) {
    console.warn('Could not sync active membershipPeriod role:', err);
  }
}

/**
 * Seamless migration helper called on login after loading user's messes:
 * - 0 active messes: leaves activeMessId null (ensures archived messes have period records).
 * - 1 active mess: atomically locks users/{uid}.activeMessId to that mess and backfills its period doc if missing.
 * - 2+ active messes: returns needsPrimarySelection=true without touching any mess data.
 */
export async function syncLegacyMembershipsOnLogin(params: {
  uid: string;
  messes: MessWithRole[];
  currentProfileActiveMessId?: string | null;
}): Promise<{
  needsPrimarySelection: boolean;
  periods: MembershipPeriodRecord[];
}> {
  const { uid, messes, currentProfileActiveMessId } = params;
  const classified = classifyLegacyMemberships(messes);
  const existingPeriods = await fetchUserMembershipPeriods(uid);
  const periodByMessStatus = new Set(
    existingPeriods.map((p) => `${p.messId}:${p.status}`)
  );

  if (classified.mode === 'multiple') {
    const alreadyHasValidPrimary =
      Boolean(currentProfileActiveMessId) &&
      classified.activeMesses.some((m) => m.id === currentProfileActiveMessId);
    return {
      needsPrimarySelection: !alreadyHasValidPrimary,
      periods: existingPeriods,
    };
  }

  let mutated = false;
  let needsReassignAfterRelease = false;
  const batch = writeBatch(db);

  // Backfill active period & lock for single active mess
  if (classified.mode === 'single') {
    const primary = classified.activeMesses[0];
    if (currentProfileActiveMessId && currentProfileActiveMessId !== primary.id) {
      // Rules only allow activeMessId transitions via null -> mid
      batch.update(doc(db, 'users', uid), {
        activeMessId: null,
        lastMessId: primary.id,
      });
      needsReassignAfterRelease = true;
      mutated = true;
    } else if (!currentProfileActiveMessId) {
      batch.update(doc(db, 'users', uid), {
        activeMessId: primary.id,
        lastMessId: primary.id,
      });
      mutated = true;
    }
    if (!periodByMessStatus.has(`${primary.id}:active`)) {
      queueNewPeriodInBatch(batch, {
        userId: uid,
        messId: primary.id,
        messName: primary.name,
        area: primary.area,
        role: resolveEffectivePeriodRole(primary.myRole, primary.myIsHelper),
        joinDate: primary.myJoinDate || getTodayDhakaYMD(),
        status: 'active',
      });
      mutated = true;
    }
  } else if (currentProfileActiveMessId) {
    // User has 0 active messes, but lock pointer is stale -> release it cleanly
    batch.update(doc(db, 'users', uid), {
      activeMessId: null,
    });
    mutated = true;
  }

  // Backfill left period history docs for already-left messes so archive shows cleanly
  for (const archived of classified.archivedMesses) {
    if (!periodByMessStatus.has(`${archived.id}:left`)) {
      queueNewPeriodInBatch(batch, {
        userId: uid,
        messId: archived.id,
        messName: archived.name,
        area: archived.area,
        role: resolveEffectivePeriodRole(archived.myRole, archived.myIsHelper),
        joinDate: archived.myJoinDate || archived.myLeaveDate || getTodayDhakaYMD(),
        leaveDate: archived.myLeaveDate || getTodayDhakaYMD(),
        status: 'left',
      });
      mutated = true;
    }
  }

  if (mutated) {
    try {
      await batch.commit();
      if (needsReassignAfterRelease && classified.mode === 'single') {
        const primary = classified.activeMesses[0];
        await updateDoc(doc(db, 'users', uid), {
          activeMessId: primary.id,
          lastMessId: primary.id,
        });
      }
      return {
        needsPrimarySelection: false,
        periods: await fetchUserMembershipPeriods(uid),
      };
    } catch (err) {
      console.warn('Legacy membership period sync skipped:', err);
    }
  }

  return {
    needsPrimarySelection: false,
    periods: existingPeriods,
  };
}

export interface PrimaryMessSelectionResult {
  archivedCount: number;
  emptyDuplicateCount: number;
  preservedDataCount: number;
}

async function messHasAnyAccountData(messId: string): Promise<boolean> {
  const subcollections = ['meals', 'bazar', 'deposits', 'fixedCosts'] as const;
  const checks = await Promise.all(
    subcollections.map(async (sub) => {
      try {
        const snap = await getDocs(
          query(collection(db, 'messes', messId, sub), limit(1))
        );
        return !snap.empty;
      } catch {
        // Conservative: treat unreadable data as non-empty so it is always preserved
        return true;
      }
    })
  );
  return checks.some(Boolean);
}

async function readFreshDoc(ref: ReturnType<typeof doc>) {
  try {
    return await getDocFromServer(ref);
  } catch {
    return await getDoc(ref);
  }
}

/**
 * Resolves a legacy multi-mess user's choice of primary mess.
 * - Sets users/{uid}.activeMessId = primaryMess.id
 * - Archives every other active mess as read-only (status: 'left', leaveDate: today)
 *   WITHOUT deleting any হিসাব/meal/bazar/deposit data.
 * - For single-member messes where the user is manager (e.g. duplicate empty messes),
 *   closes the mess doc (`closed: true, memberCount: 0, inviteEnabled: false,
 *   closedAt: serverTimestamp(), closedReason: 'last_member_left'`) in the SAME batch
 *   so Firestore rules allow updating the manager's member doc to `status: 'left'`.
 * - Refuses to silently leave any multi-member mess manager-less.
 */
export async function applyPrimaryMessSelection(params: {
  uid: string;
  primaryMess: MessWithRole;
  allActiveMesses: MessWithRole[];
}): Promise<PrimaryMessSelectionResult> {
  const { uid, primaryMess, allActiveMesses } = params;

  // Dedupe non-primary messes by ID so a batch never double-writes the same doc
  const otherMap = new Map<string, MessWithRole>();
  for (const m of allActiveMesses) {
    if (!m?.id || m.id === primaryMess.id || otherMap.has(m.id)) continue;
    otherMap.set(m.id, m);
  }
  const others = Array.from(otherMap.values());

  // Guard: never silently leave a multi-member mess manager-less
  const blockingManagerMess = others.find((m) => !canArchiveMessDuringPrimarySelection(m));
  if (blockingManagerMess) {
    throw new Error(
      `আপনি "${blockingManagerMess.name}" মেসের ম্যানেজার। অন্য মেসকে মূল মেস করার আগে সেখানে ম্যানেজারের দায়িত্ব হস্তান্তর করুন।`
    );
  }

  const todayYMD = getTodayDhakaYMD();

  const [existingPeriods, userSnap, otherSnapshots] = await Promise.all([
    fetchUserMembershipPeriods(uid),
    readFreshDoc(doc(db, 'users', uid)),
    Promise.all(
      others.map(async (other) => {
        const [messSnap, memberSnap, ptrSnap, hasData] = await Promise.all([
          readFreshDoc(doc(db, 'messes', other.id)),
          readFreshDoc(doc(db, 'messes', other.id, 'members', uid)),
          readFreshDoc(doc(db, 'users', uid, 'memberships', other.id)),
          messHasAnyAccountData(other.id),
        ]);
        const messData = messSnap.exists() ? (messSnap.data() as Record<string, unknown>) : null;
        const inviteCode =
          messData && typeof messData.inviteCode === 'string' && messData.inviteCode.trim()
            ? messData.inviteCode.trim()
            : '';
        let inviteExists = false;
        let inviteActive = false;
        if (inviteCode) {
          try {
            const invSnap = await readFreshDoc(doc(db, 'invites', inviteCode));
            if (invSnap.exists()) {
              inviteExists = true;
              inviteActive = invSnap.data()?.active !== false;
            }
          } catch {
            inviteExists = false;
          }
        }
        return {
          other,
          messExists: messSnap.exists(),
          messData,
          memberExists: memberSnap.exists(),
          memberData: memberSnap.exists()
            ? (memberSnap.data() as Record<string, unknown>)
            : null,
          ptrExists: ptrSnap.exists(),
          ptrData: ptrSnap.exists() ? (ptrSnap.data() as Record<string, unknown>) : null,
          hasData,
          inviteCode,
          inviteExists,
          inviteActive,
        };
      })
    ),
  ]);

  // Verify on fresh server data that no non-primary mess is actually a multi-member manager mess
  for (const snap of otherSnapshots) {
    if (!snap.messExists || !snap.memberExists) continue;
    const memberStatus = snap.memberData?.status === 'left' ? 'left' : 'active';
    const memberRole = snap.memberData?.role === 'manager' ? 'manager' : 'member';
    const freshMemberCount =
      typeof snap.messData?.memberCount === 'number'
        ? snap.messData.memberCount
        : snap.other.memberCount ?? 1;
    if (memberStatus === 'active' && memberRole === 'manager' && freshMemberCount > 1) {
      throw new Error(
        `আপনি "${snap.other.name}" মেসের ম্যানেজার। অন্য মেসকে মূল মেস করার আগে সেখানে ম্যানেজারের দায়িত্ব হস্তান্তর করুন।`
      );
    }
  }

  const existingActiveByMess = new Map<string, MembershipPeriodRecord[]>();
  for (const p of existingPeriods) {
    if (p.status !== 'active') continue;
    const arr = existingActiveByMess.get(p.messId) ?? [];
    arr.push(p);
    existingActiveByMess.set(p.messId, arr);
  }

  let archivedCount = 0;
  let emptyDuplicateCount = 0;
  let preservedDataCount = 0;

  // P0 fix: this used to be ONE giant atomic batch spanning every duplicate
  // mess (member + mess close + invite + pointer + periods + user lock).
  // Firestore rules cap get()/exists() access calls per request (20 for
  // multi-document writes); with 2+ duplicate messes the batch evaluations
  // exceeded that cap, so the whole commit was denied with a generic
  // permission error and no step could be identified. Now each mess is
  // archived in its own small core batch, and pointer/period/invite writes
  // are separate best-effort steps that log the real Firestore error.
  const logStepError = (step: string, err: unknown) => {
    console.error(`[primary-mess] step failed: ${step}`, err);
  };
  const bestEffort = async (step: string, run: () => Promise<void>) => {
    try {
      await run();
    } catch (err) {
      logStepError(step, err);
    }
  };

  // 1. Archive every non-primary active mess (data preserved read-only; never delete)
  for (const snap of otherSnapshots) {
    const {
      other,
      messExists,
      messData,
      memberExists,
      memberData,
      ptrExists,
      ptrData,
      hasData,
      inviteCode,
      inviteExists,
      inviteActive,
    } = snap;

    const alreadyClosed = messData?.closed === true;
    const memberAlreadyLeft = memberData?.status === 'left';
    const freshRole: 'manager' | 'member' =
      memberData?.role === 'manager' ? 'manager' : other.myRole === 'manager' ? 'manager' : 'member';
    const freshMemberCount =
      typeof messData?.memberCount === 'number' ? messData.memberCount : other.memberCount ?? 1;

    if (hasData) {
      preservedDataCount += 1;
    } else {
      emptyDuplicateCount += 1;
    }

    let memberWillBeLeft = memberAlreadyLeft;

    if (messExists && memberExists && !memberAlreadyLeft && !alreadyClosed) {
      // Deactivate the invite FIRST, while the user is still the active
      // manager (rules require isManager for invite updates; after leaving
      // that check would fail). Best-effort: a stale invite must not block
      // archiving.
      if (
        freshRole === 'manager' &&
        freshMemberCount <= 1 &&
        inviteCode &&
        inviteExists &&
        inviteActive
      ) {
        await bestEffort(`invite-deactivate:${other.id}`, async () => {
          await updateDoc(doc(db, 'invites', inviteCode), { active: false });
        });
      }

      // Core step (must stay together): rules require
      // messAfter(mid).closed == true when a manager leaves a
      // single-member mess, and mess close requires memberLeftAfter.
      const coreBatch = writeBatch(db);
      coreBatch.update(doc(db, 'messes', other.id, 'members', uid), {
        status: 'left',
        leaveDate: todayYMD,
        isHelper: false,
        helperAssignedBy: null,
        helperAssignedAt: null,
        updatedAt: serverTimestamp(),
      });
      if (freshRole === 'manager' && freshMemberCount <= 1) {
        coreBatch.update(doc(db, 'messes', other.id), {
          memberCount: 0,
          inviteEnabled: false,
          closed: true,
          closedAt: serverTimestamp(),
          closedReason: 'last_member_left',
        });
      }
      try {
        await coreBatch.commit();
      } catch (err) {
        logStepError(`archive-member:${other.id}`, err);
        throw err;
      }
      memberWillBeLeft = true;
      archivedCount += 1;
    }

    // Pointer doc: best-effort, never blocks the archive.
    if (memberWillBeLeft) {
      await bestEffort(`membership-pointer:${other.id}`, async () => {
        if (ptrExists) {
          if (ptrData?.status !== 'left') {
            await updateDoc(doc(db, 'users', uid, 'memberships', other.id), {
              status: 'left',
              leaveDate: todayYMD,
            });
          }
        } else if (messExists && !alreadyClosed) {
          const ptrBatch = writeBatch(db);
          ptrBatch.set(doc(db, 'users', uid, 'memberships', other.id), {
            messId: other.id,
            role: freshRole,
            joinedAt: serverTimestamp(),
            status: 'left',
            joinDate:
              typeof memberData?.joinDate === 'string' && isValidYMD(memberData.joinDate)
                ? memberData.joinDate
                : other.myJoinDate || todayYMD,
            leaveDate: todayYMD,
          });
          await ptrBatch.commit();
        }
      });
    }

    // Period records: best-effort history, never blocks the archive.
    await bestEffort(`membership-period:${other.id}`, async () => {
      const openPeriods = existingActiveByMess.get(other.id) ?? [];
      const periodBatch = writeBatch(db);
      if (openPeriods.length > 0) {
        for (const period of openPeriods) {
          periodBatch.update(doc(db, 'users', uid, 'membershipPeriods', period.id), {
            status: 'left',
            leaveDate: todayYMD,
            updatedAt: serverTimestamp(),
          });
        }
        await periodBatch.commit();
      } else if (memberWillBeLeft) {
        queueNewPeriodInBatch(periodBatch, {
          userId: uid,
          messId: other.id,
          messName: other.name,
          area: other.area,
          role: resolveEffectivePeriodRole(freshRole, other.myIsHelper),
          joinDate: other.myJoinDate || todayYMD,
          leaveDate: todayYMD,
          status: 'left',
        });
        await periodBatch.commit();
      }
    });
  }

  const userData = userSnap.exists() ? (userSnap.data() as Record<string, unknown>) : {};
  const currentActiveId =
    typeof userData.activeMessId === 'string' && userData.activeMessId
      ? userData.activeMessId
      : null;
  const currentLastId =
    typeof userData.lastMessId === 'string' && userData.lastMessId
      ? userData.lastMessId
      : null;

  // 2. Lock users/{uid}.activeMessId to the chosen primary mess.
  // Rules forbid jumping oldMid -> newMid directly, so release to null
  // first (the old mess member doc is already 'left' from step 1), then
  // lock null -> primary. Best-effort with one retry: archiving already
  // succeeded, and syncLegacyMembershipsOnLogin re-locks on next load if
  // this write is denied, so a lock failure must not trap the user in
  // the picker dialog again.
  const lockPrimary = async () => {
    await updateDoc(doc(db, 'users', uid), {
      activeMessId: primaryMess.id,
      lastMessId: primaryMess.id,
    });
  };
  if (currentActiveId && currentActiveId !== primaryMess.id) {
    await bestEffort('active-mess-release', async () => {
      await updateDoc(doc(db, 'users', uid), {
        activeMessId: null,
        lastMessId: primaryMess.id,
      });
    });
    await bestEffort('active-mess-lock', async () => {
      try {
        await lockPrimary();
      } catch {
        await lockPrimary();
      }
    });
  } else if (currentActiveId === primaryMess.id) {
    if (currentLastId !== primaryMess.id) {
      await bestEffort('last-mess-update', async () => {
        await updateDoc(doc(db, 'users', uid), {
          lastMessId: primaryMess.id,
        });
      });
    }
  } else {
    await bestEffort('active-mess-lock', async () => {
      try {
        await lockPrimary();
      } catch {
        await lockPrimary();
      }
    });
  }

  // 3. Ensure primary mess has an active period record (best-effort).
  if (!existingActiveByMess.has(primaryMess.id)) {
    await bestEffort(`primary-period:${primaryMess.id}`, async () => {
      const periodBatch = writeBatch(db);
      queueNewPeriodInBatch(periodBatch, {
        userId: uid,
        messId: primaryMess.id,
        messName: primaryMess.name,
        area: primaryMess.area,
        role: resolveEffectivePeriodRole(primaryMess.myRole, primaryMess.myIsHelper),
        joinDate: primaryMess.myJoinDate || todayYMD,
        status: 'active',
      });
      await periodBatch.commit();
    });
  }

  return {
    archivedCount,
    emptyDuplicateCount,
    preservedDataCount,
  };
}
