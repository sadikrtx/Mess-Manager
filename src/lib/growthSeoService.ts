import {
  addDoc,
  collection,
  doc,
  getDoc,
  getDocs,
  limit,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  Timestamp,
  where,
  type Unsubscribe,
} from 'firebase/firestore';
import { adminDb, db } from './firebase';
import { normalizeAdminEmail } from './adminConfig';
import { appendPlatformAudit } from './adminService';
import {
  DEFAULT_SEO_SETTINGS,
  deriveReferralCode,
  extractReferrerHost,
  normalizeReferralCodeInput,
  normalizeSeoSettings,
  type AreaSeoOverride,
  type GrowthEventRecord,
  type GrowthEventType,
  type ReferralRecord,
  type SeoSettings,
} from './growthSeoEngine';

const SEO_CONFIG_PATH = ['platformSettings', 'seoConfig'] as const;
const PENDING_REF_STORAGE_KEY = 'mm_pending_ref_code';
const VISIT_SESSION_KEY = 'mm_growth_visit_tracked';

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
// SEO Config — Public Read + Super Admin Save
// ============================================================================

export function subscribeSeoConfig(onUpdate: (seo: SeoSettings) => void): Unsubscribe {
  return onSnapshot(
    doc(db, SEO_CONFIG_PATH[0], SEO_CONFIG_PATH[1]),
    (snap) => {
      if (!snap.exists()) {
        onUpdate({ ...DEFAULT_SEO_SETTINGS, areas: {} });
        return;
      }
      const data = snap.data();
      onUpdate(normalizeSeoSettings(data, tsToMs(data.updatedAt) || null));
    },
    () => {
      onUpdate({ ...DEFAULT_SEO_SETTINGS, areas: {} });
    }
  );
}

export async function fetchSeoConfigAdmin(): Promise<SeoSettings> {
  const snap = await getDoc(doc(adminDb, SEO_CONFIG_PATH[0], SEO_CONFIG_PATH[1]));
  if (!snap.exists()) return { ...DEFAULT_SEO_SETTINGS, areas: {} };
  const data = snap.data();
  return normalizeSeoSettings(data, tsToMs(data.updatedAt) || null);
}

export async function saveSeoConfigAdmin(params: {
  siteTitle: string;
  metaDescription: string;
  ogTitle: string;
  ogDescription: string;
  ogImage: string;
  keywords: string;
  areas: Record<string, AreaSeoOverride>;
  actorEmail: string;
  reason?: string;
}): Promise<void> {
  const emailLower = normalizeAdminEmail(params.actorEmail);
  const cleanAreas: Record<string, AreaSeoOverride> = {};
  for (const [slug, ov] of Object.entries(params.areas)) {
    cleanAreas[slug] = {
      enabled: ov.enabled !== false,
      seoTitle: ov.seoTitle.trim().slice(0, 120),
      seoDescription: ov.seoDescription.trim().slice(0, 260),
    };
  }

  // Strictly 9 keys to match Firestore rules iSz(9)
  await setDoc(doc(adminDb, SEO_CONFIG_PATH[0], SEO_CONFIG_PATH[1]), {
    siteTitle: params.siteTitle.trim().slice(0, 120) || DEFAULT_SEO_SETTINGS.siteTitle,
    metaDescription:
      params.metaDescription.trim().slice(0, 260) || DEFAULT_SEO_SETTINGS.metaDescription,
    ogTitle: params.ogTitle.trim().slice(0, 120) || DEFAULT_SEO_SETTINGS.ogTitle,
    ogDescription:
      params.ogDescription.trim().slice(0, 260) || DEFAULT_SEO_SETTINGS.ogDescription,
    ogImage: params.ogImage.trim().slice(0, 500),
    keywords: params.keywords.trim().slice(0, 320),
    areas: cleanAreas,
    updatedByEmail: emailLower,
    updatedAt: serverTimestamp(),
  });

  await appendPlatformAudit({
    actorEmail: emailLower,
    action: 'app_update_save',
    targetType: 'settings',
    targetId: 'seoConfig',
    reason: (params.reason || 'SEO settings updated').slice(0, 300),
    details: `SEO config saved (${Object.keys(cleanAreas).length} area overrides)`,
  });
}

// ============================================================================
// Growth Events — Lightweight Anonymous Public Tracking + Admin Fetch
// ============================================================================

export async function trackGrowthEvent(params: {
  type: GrowthEventType;
  route?: string;
  targetId?: string;
  referrer?: string;
}): Promise<void> {
  try {
    // Deduplicate landing visits once per browser tab session
    if (params.type === 'visit' && typeof sessionStorage !== 'undefined') {
      if (sessionStorage.getItem(VISIT_SESSION_KEY) === '1') return;
      sessionStorage.setItem(VISIT_SESSION_KEY, '1');
    }

    const safeRoute = (
      params.route ?? (typeof window !== 'undefined' ? window.location.pathname : '/')
    ).slice(0, 160);
    const safeReferrer = extractReferrerHost(
      params.referrer ?? (typeof document !== 'undefined' ? document.referrer : '')
    );
    const safeTargetId = (params.targetId || '').slice(0, 128);

    // Strictly 5 keys to match Firestore rules iSz(5) — zero PII
    await addDoc(collection(db, 'growthEvents'), {
      type: params.type,
      route: safeRoute,
      referrer: safeReferrer,
      targetId: safeTargetId,
      createdAt: serverTimestamp(),
    });
  } catch {
    // Analytics must never interrupt user flows
  }
}

export async function fetchGrowthEventsAdmin(maxRows = 1500): Promise<GrowthEventRecord[]> {
  const snap = await getDocs(
    query(
      collection(adminDb, 'growthEvents'),
      orderBy('createdAt', 'desc'),
      limit(Math.max(100, Math.min(maxRows, 2500)))
    )
  );
  return snap.docs.map((d) => {
    const raw = d.data();
    const rawType = raw.type;
    const type: GrowthEventType =
      rawType === 'signup_click' ||
      rawType === 'seat_view' ||
      rawType === 'enquiry_click'
        ? rawType
        : 'visit';
    return {
      id: d.id,
      type,
      route: typeof raw.route === 'string' ? raw.route : '/',
      referrer: typeof raw.referrer === 'string' ? raw.referrer : 'Direct',
      targetId: typeof raw.targetId === 'string' ? raw.targetId : '',
      createdAtMs: tsToMs(raw.createdAt),
    };
  });
}

// ============================================================================
// Referral System — Per-User Code, Attribution, Stats (zero reward promise)
// ============================================================================

export function captureReferralFromUrl(): string | null {
  if (typeof window === 'undefined') return null;
  try {
    const params = new URLSearchParams(window.location.search);
    const raw = params.get('ref');
    const code = normalizeReferralCodeInput(raw);
    if (!code) return null;
    localStorage.setItem(PENDING_REF_STORAGE_KEY, code);
    return code;
  } catch {
    return null;
  }
}

export function getPendingReferralCode(): string | null {
  if (typeof window === 'undefined') return null;
  try {
    return normalizeReferralCodeInput(localStorage.getItem(PENDING_REF_STORAGE_KEY));
  } catch {
    return null;
  }
}

function clearPendingReferralCode(): void {
  try {
    localStorage.removeItem(PENDING_REF_STORAGE_KEY);
  } catch {
    // ignore
  }
}

export function buildUserReferralUrl(code: string): string {
  const origin =
    typeof window !== 'undefined' && window.location.origin
      ? window.location.origin.replace(/\/+$/, '')
      : 'https://messfamily.web.app';
  return `${origin}/login?mode=signup&ref=${encodeURIComponent(code)}`;
}

/**
 * Ensures the signed-in user has their referral code registered and, if they are
 * brand new (no userReferrals/{uid} doc yet), attributes any pending ?ref= code.
 */
export async function ensureUserReferralRecord(uid: string): Promise<ReferralRecord | null> {
  if (!uid) return null;
  const code = deriveReferralCode(uid);
  if (!code) return null;

  try {
    // Ensure code lookup doc exists (strictly 2 keys: ownerUid, createdAt)
    const codeRef = doc(db, 'referralCodes', code);
    const codeSnap = await getDoc(codeRef);
    if (!codeSnap.exists()) {
      await setDoc(codeRef, {
        ownerUid: uid,
        createdAt: serverTimestamp(),
      });
    } else if (codeSnap.data()?.ownerUid && codeSnap.data().ownerUid !== uid) {
      // Avoid overwriting or colliding with another account's referral code
      return null;
    }

    const myRefDoc = doc(db, 'userReferrals', uid);
    const mySnap = await getDoc(myRefDoc);
    if (mySnap.exists()) {
      const d = mySnap.data();
      clearPendingReferralCode();
      return {
        userId: uid,
        code: typeof d.code === 'string' ? d.code : code,
        referrerUid: typeof d.referrerUid === 'string' ? d.referrerUid : null,
        referrerCode: typeof d.referrerCode === 'string' ? d.referrerCode : null,
        createdAtMs: tsToMs(d.createdAt),
      };
    }

    // Attribute pending referral code if valid and not self
    const pendingCode = getPendingReferralCode();
    let referrerUid: string | null = null;
    let referrerCode: string | null = null;
    if (pendingCode && pendingCode !== code) {
      try {
        const refSnap = await getDoc(doc(db, 'referralCodes', pendingCode));
        if (refSnap.exists()) {
          const ownerUid = refSnap.data().ownerUid;
          if (typeof ownerUid === 'string' && ownerUid && ownerUid !== uid) {
            referrerUid = ownerUid;
            referrerCode = pendingCode;
          }
        }
      } catch {
        // Invalid/missing ref code — continue without blocking signup
      }
    }

    // Strictly 4 keys to match Firestore rules iSz(4)
    await setDoc(myRefDoc, {
      code,
      referrerUid,
      referrerCode,
      createdAt: serverTimestamp(),
    });
    clearPendingReferralCode();

    return {
      userId: uid,
      code,
      referrerUid,
      referrerCode,
      createdAtMs: Date.now(),
    };
  } catch {
    return null;
  }
}

export async function fetchMyReferralStats(uid: string): Promise<{
  code: string;
  inviteUrl: string;
  referredCount: number;
}> {
  const fallbackCode = deriveReferralCode(uid);
  try {
    const rec = await ensureUserReferralRecord(uid);
    const activeCode = rec?.code || fallbackCode;
    const inviteUrl = buildUserReferralUrl(activeCode);
    const q = query(
      collection(db, 'userReferrals'),
      where('referrerUid', '==', uid),
      limit(200)
    );
    const snap = await getDocs(q);
    return {
      code: activeCode,
      inviteUrl,
      referredCount: snap.size,
    };
  } catch {
    return {
      code: fallbackCode,
      inviteUrl: buildUserReferralUrl(fallbackCode),
      referredCount: 0,
    };
  }
}

export async function fetchAllReferralsAdmin(maxRows = 500): Promise<ReferralRecord[]> {
  const snap = await getDocs(
    query(collection(adminDb, 'userReferrals'), limit(Math.max(50, Math.min(maxRows, 1000))))
  );
  return snap.docs.map((d) => {
    const raw = d.data();
    return {
      userId: d.id,
      code: typeof raw.code === 'string' ? raw.code : deriveReferralCode(d.id),
      referrerUid: typeof raw.referrerUid === 'string' ? raw.referrerUid : null,
      referrerCode: typeof raw.referrerCode === 'string' ? raw.referrerCode : null,
      createdAtMs: tsToMs(raw.createdAt),
    };
  });
}

export async function fetchUserReferralDetailAdmin(targetUid: string): Promise<{
  code: string;
  inviteUrl: string;
  referrerUid: string | null;
  referrerCode: string | null;
  referredUserIds: string[];
}> {
  let code = deriveReferralCode(targetUid);
  let referrerUid: string | null = null;
  let referrerCode: string | null = null;
  const referredUserIds: string[] = [];

  try {
    const ownSnap = await getDoc(doc(adminDb, 'userReferrals', targetUid));
    if (ownSnap.exists()) {
      const d = ownSnap.data();
      if (typeof d.code === 'string' && d.code.trim()) {
        code = d.code.trim().toUpperCase();
      }
      referrerUid = typeof d.referrerUid === 'string' ? d.referrerUid : null;
      referrerCode = typeof d.referrerCode === 'string' ? d.referrerCode : null;
    }
    const listSnap = await getDocs(
      query(
        collection(adminDb, 'userReferrals'),
        where('referrerUid', '==', targetUid),
        limit(100)
      )
    );
    listSnap.docs.forEach((docSnap) => {
      referredUserIds.push(docSnap.id);
    });
  } catch {
    // Return honest empty defaults if unavailable
  }

  return {
    code,
    inviteUrl: buildUserReferralUrl(code),
    referrerUid,
    referrerCode,
    referredUserIds,
  };
}
