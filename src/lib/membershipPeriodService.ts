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
    let activeMessName: string | null = null;
    try {
      const mSnap = await getDoc(doc(db, 'messes', lockedId));
      if (mSnap.exists()) {
        activeMessName = String(mSnap.data().name ?? '').trim() || null;
      }
    } catch {
      activeMessName = null;
    }
    return { activeMessId: lockedId, activeMessName };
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
    try {
      const memberSnap = await getDoc(doc(db, 'messes', mid, 'members', uid));
      if (!memberSnap.exists()) continue;
      if (memberSnap.data().status !== 'left') {
        let name: string | null = null;
        try {
          const mSnap = await getDoc(doc(db, 'messes', mid));
          if (mSnap.exists()) {
            name = String(mSnap.data().name ?? '').trim() || null;
          }
        } catch {
          name = null;
        }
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
    // If activeMessId already matches one active mess? Even then, prompt user once if >1 are genuinely active!
    return {
      needsPrimarySelection: true,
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

/**
 * Resolves a legacy multi-mess user's choice of primary mess.
 * - Sets users/{uid}.activeMessId = primaryMess.id
 * - Archives every other active mess as read-only (status: 'left', leaveDate: today) WITHOUT deleting any হিসাব/meal/bazar/deposit data.
 * - Refuses to silently leave any multi-member mess manager-less.
 */
export async function applyPrimaryMessSelection(params: {
  uid: string;
  primaryMess: MessWithRole;
  allActiveMesses: MessWithRole[];
}): Promise<void> {
  const { uid, primaryMess, allActiveMesses } = params;
  const others = allActiveMesses.filter((m) => m.id !== primaryMess.id);

  // Guard: never silently leave a multi-member mess manager-less
  const blockingManagerMess = others.find((m) => !canArchiveMessDuringPrimarySelection(m));
  if (blockingManagerMess) {
    throw new Error(
      `আপনি "${blockingManagerMess.name}" মেসের ম্যানেজার। অন্য মেসকে মূল মেস করার আগে সেখানে ম্যানেজারের দায়িত্ব হস্তান্তর করুন।`
    );
  }

  const todayYMD = getTodayDhakaYMD();
  const existingPeriods = await fetchUserMembershipPeriods(uid);
  const existingActiveByMess = new Map<string, MembershipPeriodRecord[]>();
  for (const p of existingPeriods) {
    if (p.status !== 'active') continue;
    const arr = existingActiveByMess.get(p.messId) ?? [];
    arr.push(p);
    existingActiveByMess.set(p.messId, arr);
  }

  const membershipPtrExistence = await Promise.all(
    others.map(async (other) => {
      try {
        const snap = await getDoc(doc(db, 'users', uid, 'memberships', other.id));
        return snap.exists();
      } catch {
        return false;
      }
    })
  );

  const batch = writeBatch(db);

  // 1. Archive every non-primary active mess (data preserved read-only)
  for (let idx = 0; idx < others.length; idx++) {
    const other = others[idx];
    batch.update(doc(db, 'messes', other.id, 'members', uid), {
      status: 'left',
      leaveDate: todayYMD,
      isHelper: false,
      helperAssignedBy: null,
      helperAssignedAt: null,
      updatedAt: serverTimestamp(),
    });
    if (membershipPtrExistence[idx]) {
      batch.update(doc(db, 'users', uid, 'memberships', other.id), {
        status: 'left',
        leaveDate: todayYMD,
      });
    } else {
      batch.set(doc(db, 'users', uid, 'memberships', other.id), {
        messId: other.id,
        role: other.myRole,
        joinedAt: serverTimestamp(),
        status: 'left',
        joinDate: other.myJoinDate || todayYMD,
        leaveDate: todayYMD,
      });
    }
    if (other.myRole === 'member' || other.memberCount > 1) {
      // Only decrement memberCount via rules if manager? Actually members can't update messes.memberCount when leaving,
      // so skip direct memberCount write here to respect strict rules (UI counts active member docs directly!).
    }
    const openPeriods = existingActiveByMess.get(other.id) ?? [];
    if (openPeriods.length > 0) {
      for (const p of openPeriods) {
        batch.update(doc(db, 'users', uid, 'membershipPeriods', p.id), {
          status: 'left',
          leaveDate: todayYMD,
          updatedAt: serverTimestamp(),
        });
      }
    } else {
      queueNewPeriodInBatch(batch, {
        userId: uid,
        messId: other.id,
        messName: other.name,
        area: other.area,
        role: resolveEffectivePeriodRole(other.myRole, other.myIsHelper),
        joinDate: other.myJoinDate || todayYMD,
        leaveDate: todayYMD,
        status: 'left',
      });
    }
  }

  const userSnap = await getDoc(doc(db, 'users', uid));
  const currentActiveId =
    userSnap.exists() && typeof userSnap.data().activeMessId === 'string'
      ? (userSnap.data().activeMessId as string)
      : null;

  const needsTwoStepSwitch = Boolean(
    currentActiveId && currentActiveId !== primaryMess.id
  );

  // 2. Lock users/{uid}.activeMessId to the chosen primary mess
  if (needsTwoStepSwitch) {
    // Rules strictly forbid jumping activeMessId directly from oldMid -> newMid.
    // Release oldMid -> null in the archive batch, then lock null -> primaryMess.id.
    batch.update(doc(db, 'users', uid), {
      activeMessId: null,
      lastMessId: primaryMess.id,
    });
  } else if (currentActiveId === primaryMess.id) {
    batch.update(doc(db, 'users', uid), {
      lastMessId: primaryMess.id,
    });
  } else {
    batch.update(doc(db, 'users', uid), {
      activeMessId: primaryMess.id,
      lastMessId: primaryMess.id,
    });
  }

  // 3. Ensure primary mess has an active period record
  if (!existingActiveByMess.has(primaryMess.id)) {
    queueNewPeriodInBatch(batch, {
      userId: uid,
      messId: primaryMess.id,
      messName: primaryMess.name,
      area: primaryMess.area,
      role: resolveEffectivePeriodRole(primaryMess.myRole, primaryMess.myIsHelper),
      joinDate: primaryMess.myJoinDate || todayYMD,
      status: 'active',
    });
  }

  await batch.commit();

  if (needsTwoStepSwitch) {
    await updateDoc(doc(db, 'users', uid), {
      activeMessId: primaryMess.id,
      lastMessId: primaryMess.id,
    });
  }
}
