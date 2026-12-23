import {
  collection,
  deleteDoc,
  doc,
  getDocs,
  increment,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  type Timestamp,
  type Unsubscribe,
} from 'firebase/firestore';
import { adminDb, db as mainDb } from './firebase';
import { normalizeAdminEmail } from './adminConfig';
import { appendPlatformAudit } from './adminService';
import {
  DEFAULT_PROMO_CONFIG,
  isSafePromoUrl,
  type CrossPromoConfig,
  type CrossPromoItem,
  type PromoPlacement,
} from './promoEngine';

function tsToMs(val: unknown): number | null {
  if (!val) return null;
  if (typeof val === 'number' && Number.isFinite(val)) return val;
  if (val instanceof Date) return val.getTime();
  if (typeof (val as Timestamp)?.toMillis === 'function') {
    return (val as Timestamp).toMillis();
  }
  return null;
}

function mapPromoDoc(id: string, raw: Record<string, unknown>): CrossPromoItem {
  const placement: PromoPlacement =
    raw.placement === 'home' || raw.placement === 'feed' ? raw.placement : 'both';
  return {
    id,
    title: typeof raw.title === 'string' ? raw.title : '',
    subtitle: typeof raw.subtitle === 'string' ? raw.subtitle : '',
    buttonLabel:
      typeof raw.buttonLabel === 'string' && raw.buttonLabel.trim()
        ? raw.buttonLabel
        : 'দেখুন',
    linkUrl: typeof raw.linkUrl === 'string' ? raw.linkUrl : '',
    imageUrl: typeof raw.imageUrl === 'string' ? raw.imageUrl : '',
    active: raw.active === true,
    order: typeof raw.order === 'number' && Number.isFinite(raw.order) ? raw.order : 0,
    placement,
    startDate:
      typeof raw.startDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(raw.startDate)
        ? raw.startDate
        : null,
    endDate:
      typeof raw.endDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(raw.endDate)
        ? raw.endDate
        : null,
    viewCount:
      typeof raw.viewCount === 'number' && Number.isFinite(raw.viewCount)
        ? Math.max(0, Math.floor(raw.viewCount))
        : 0,
    clickCount:
      typeof raw.clickCount === 'number' && Number.isFinite(raw.clickCount)
        ? Math.max(0, Math.floor(raw.clickCount))
        : 0,
    createdByEmail:
      typeof raw.createdByEmail === 'string' ? raw.createdByEmail : '',
    createdAtMs: tsToMs(raw.createdAt),
    updatedAtMs: tsToMs(raw.updatedAt),
  };
}

// ============================================================================
// User-Side Live Subscriptions & Atomic View/Click Counters
// ============================================================================

export function subscribePromoConfig(
  onUpdate: (cfg: CrossPromoConfig) => void
): Unsubscribe {
  if (!mainDb) {
    onUpdate(DEFAULT_PROMO_CONFIG);
    return () => {};
  }
  return onSnapshot(
    doc(mainDb, 'platformSettings', 'promoConfig'),
    (snap) => {
      if (!snap.exists()) {
        onUpdate(DEFAULT_PROMO_CONFIG);
        return;
      }
      const d = snap.data();
      onUpdate({
        enabled: d.enabled !== false,
        updatedByEmail:
          typeof d.updatedByEmail === 'string' ? d.updatedByEmail : null,
        updatedAtMs: tsToMs(d.updatedAt),
      });
    },
    () => {
      onUpdate({ ...DEFAULT_PROMO_CONFIG, enabled: false });
    }
  );
}

export function subscribeActivePromosForUsers(
  onUpdate: (promos: CrossPromoItem[]) => void
): Unsubscribe {
  if (!mainDb) {
    onUpdate([]);
    return () => {};
  }
  return onSnapshot(
    query(collection(mainDb, 'platformPromos'), orderBy('order', 'asc')),
    (snap) => {
      onUpdate(
        snap.docs.map((d) => mapPromoDoc(d.id, d.data() as Record<string, unknown>))
      );
    },
    () => {
      onUpdate([]);
    }
  );
}

const VIEW_SESSION_PREFIX = 'mm_promo_viewed_s:';

/**
 * Counts a promo view strictly once per promo per placement per browser session.
 */
export function recordPromoViewOnce(
  promoId: string,
  placement: 'home' | 'feed'
): void {
  if (!mainDb || !promoId || typeof window === 'undefined') return;
  const key = `${VIEW_SESSION_PREFIX}${placement}:${promoId}`;
  try {
    if (window.sessionStorage.getItem(key) === '1') return;
    window.sessionStorage.setItem(key, '1');
  } catch {
    // proceed best effort
  }
  void updateDoc(doc(mainDb, 'platformPromos', promoId), {
    viewCount: increment(1),
  }).catch(() => {
    // non-blocking analytics counter
  });
}

/**
 * Atomically increments clickCount by 1 on tap.
 */
export function recordPromoClick(promoId: string): void {
  if (!mainDb || !promoId) return;
  void updateDoc(doc(mainDb, 'platformPromos', promoId), {
    clickCount: increment(1),
  }).catch(() => {
    // non-blocking analytics counter
  });
}

// ============================================================================
// Admin CRUD (adminDb — protected by platAdmOrSup() in firestore.rules)
// ============================================================================

export async function fetchAllPromosAdmin(): Promise<{
  config: CrossPromoConfig;
  promos: CrossPromoItem[];
}> {
  const { getDoc } = await import('firebase/firestore');
  const [cfgSnap, listSnap] = await Promise.all([
    getDoc(doc(adminDb, 'platformSettings', 'promoConfig')),
    getDocs(query(collection(adminDb, 'platformPromos'), orderBy('order', 'asc'))),
  ]);
  const promos = listSnap.docs.map((d) =>
    mapPromoDoc(d.id, d.data() as Record<string, unknown>)
  );

  let config: CrossPromoConfig = DEFAULT_PROMO_CONFIG;
  if (cfgSnap.exists()) {
    const d = cfgSnap.data();
    config = {
      enabled: d.enabled !== false,
      updatedByEmail:
        typeof d.updatedByEmail === 'string' ? d.updatedByEmail : null,
      updatedAtMs: tsToMs(d.updatedAt),
    };
  }

  return { config, promos };
}

export async function savePromoGlobalConfigAdmin(params: {
  enabled: boolean;
  actorEmail: string;
}): Promise<void> {
  const actor = normalizeAdminEmail(params.actorEmail);
  await setDoc(doc(adminDb, 'platformSettings', 'promoConfig'), {
    enabled: params.enabled,
    updatedByEmail: actor,
    updatedAt: serverTimestamp(),
  });
  await appendPlatformAudit({
    actorEmail: actor,
    action: 'promo_config_save',
    targetType: 'settings',
    targetId: 'promoConfig',
    details: params.enabled
      ? 'ক্রস-প্রোমো গ্লোবালি চালু করা হয়েছে'
      : 'ক্রস-প্রোমো গ্লোবালি বন্ধ করা হয়েছে',
  });
}

export interface SavePromoInput {
  id?: string;
  title: string;
  subtitle: string;
  buttonLabel: string;
  linkUrl: string;
  imageUrl: string;
  active: boolean;
  order: number;
  placement: PromoPlacement;
  startDate: string | null;
  endDate: string | null;
  actorEmail: string;
}

export async function savePromoAdmin(input: SavePromoInput): Promise<string> {
  const title = input.title.trim();
  const subtitle = input.subtitle.trim();
  const buttonLabel = input.buttonLabel.trim() || 'বিস্তারিত দেখুন';
  const linkUrl = input.linkUrl.trim();
  const actor = normalizeAdminEmail(input.actorEmail);

  if (!title) {
    throw new Error('প্রোমোর শিরোনাম লিখুন।');
  }
  if (!isSafePromoUrl(linkUrl)) {
    throw new Error('সঠিক https:// বা http:// লিংক URL দিন।');
  }
  if (input.startDate && input.endDate && input.endDate < input.startDate) {
    throw new Error('শেষের তারিখ শুরুর তারিখের আগে হতে পারবে না।');
  }

  const cleanStart =
    input.startDate && /^\d{4}-\d{2}-\d{2}$/.test(input.startDate)
      ? input.startDate
      : null;
  const cleanEnd =
    input.endDate && /^\d{4}-\d{2}-\d{2}$/.test(input.endDate)
      ? input.endDate
      : null;
  const cleanOrder = Number.isFinite(input.order)
    ? Math.max(0, Math.min(9999, Math.floor(input.order)))
    : 0;

  if (input.id) {
    await updateDoc(doc(adminDb, 'platformPromos', input.id), {
      title: title.slice(0, 120),
      subtitle: subtitle.slice(0, 220),
      buttonLabel: buttonLabel.slice(0, 40),
      linkUrl,
      imageUrl: input.imageUrl || '',
      active: Boolean(input.active),
      order: cleanOrder,
      placement: input.placement,
      startDate: cleanStart,
      endDate: cleanEnd,
      updatedAt: serverTimestamp(),
    });
    await appendPlatformAudit({
      actorEmail: actor,
      action: 'promo_save',
      targetType: 'settings',
      targetId: input.id,
      details: `প্রোমো আপডেট: ${title.slice(0, 80)}`,
    });
    return input.id;
  }

  const ref = doc(collection(adminDb, 'platformPromos'));
  await setDoc(ref, {
    title: title.slice(0, 120),
    subtitle: subtitle.slice(0, 220),
    buttonLabel: buttonLabel.slice(0, 40),
    linkUrl,
    imageUrl: input.imageUrl || '',
    active: Boolean(input.active),
    order: cleanOrder,
    placement: input.placement,
    startDate: cleanStart,
    endDate: cleanEnd,
    viewCount: 0,
    clickCount: 0,
    createdByEmail: actor,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });
  await appendPlatformAudit({
    actorEmail: actor,
    action: 'promo_save',
    targetType: 'settings',
    targetId: ref.id,
    details: `নতুন প্রোমো তৈরি: ${title.slice(0, 80)}`,
  });
  return ref.id;
}

export async function togglePromoActiveAdmin(params: {
  id: string;
  title: string;
  active: boolean;
  actorEmail: string;
}): Promise<void> {
  const actor = normalizeAdminEmail(params.actorEmail);
  await updateDoc(doc(adminDb, 'platformPromos', params.id), {
    active: params.active,
    updatedAt: serverTimestamp(),
  });
  await appendPlatformAudit({
    actorEmail: actor,
    action: 'promo_toggle',
    targetType: 'settings',
    targetId: params.id,
    details: `${params.title.slice(0, 60)} -> ${params.active ? 'ON' : 'OFF'}`,
  });
}

export async function deletePromoAdmin(params: {
  id: string;
  title: string;
  actorEmail: string;
}): Promise<void> {
  const actor = normalizeAdminEmail(params.actorEmail);
  await deleteDoc(doc(adminDb, 'platformPromos', params.id));
  await appendPlatformAudit({
    actorEmail: actor,
    action: 'promo_delete',
    targetType: 'settings',
    targetId: params.id,
    details: `প্রোমো মুছে ফেলা হয়েছে: ${params.title.slice(0, 80)}`,
  });
}
