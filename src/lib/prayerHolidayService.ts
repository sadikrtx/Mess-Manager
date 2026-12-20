import {
  collection,
  deleteDoc,
  doc,
  limit,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  type Unsubscribe,
} from 'firebase/firestore';
import { db } from './firebase';
import { appendAuditLog } from './auditService';
import { createNotice } from './noticeService';
import { updateMessMealSettings } from './mealService';
import { normalizeMealSettings, type MealSettings } from './mealEngine';
import { formatDisplayDate } from './dateUtils';
import {
  DEFAULT_RAMADAN_SETTINGS,
  normalizeRamadanSettings,
  validateMessClosureInput,
  type MessClosure,
  type RamadanSettings,
} from './prayerHolidayEngine';

export function subscribeMessClosures(params: {
  messId: string;
  onData: (closures: MessClosure[]) => void;
  onError?: (err: unknown) => void;
}): Unsubscribe {
  const q = query(
    collection(db, 'messes', params.messId, 'messClosures'),
    orderBy('startDate', 'desc'),
    limit(50)
  );
  return onSnapshot(
    q,
    (snap) => {
      const list: MessClosure[] = [];
      snap.forEach((d) => {
        const data = d.data();
        list.push({
          id: d.id,
          messId: typeof data.messId === 'string' ? data.messId : params.messId,
          title: typeof data.title === 'string' ? data.title : '',
          startDate: typeof data.startDate === 'string' ? data.startDate : '',
          endDate: typeof data.endDate === 'string' ? data.endDate : '',
          skipBazarDuty: Boolean(data.skipBazarDuty),
          createdBy: typeof data.createdBy === 'string' ? data.createdBy : '',
          createdByName: typeof data.createdByName === 'string' ? data.createdByName : '',
          createdAt: data.createdAt ?? null,
        });
      });
      params.onData(list);
    },
    (err) => params.onError?.(err)
  );
}

export function subscribeRamadanSettings(params: {
  messId: string;
  onData: (settings: RamadanSettings) => void;
  onError?: (err: unknown) => void;
}): Unsubscribe {
  const ref = doc(db, 'messes', params.messId, 'calendarSettings', 'main');
  return onSnapshot(
    ref,
    (snap) => {
      if (!snap.exists()) {
        params.onData({
          ...DEFAULT_RAMADAN_SETTINGS,
          weights: { ...DEFAULT_RAMADAN_SETTINGS.weights },
        });
        return;
      }
      params.onData(normalizeRamadanSettings(snap.data()));
    },
    (err) => params.onError?.(err)
  );
}

export async function createMessClosure(params: {
  messId: string;
  actorUid: string;
  actorName: string;
  title: string;
  startDate: string;
  endDate: string;
  skipBazarDuty: boolean;
  sendNotice: boolean;
}): Promise<string> {
  const err = validateMessClosureInput({
    title: params.title,
    startDate: params.startDate,
    endDate: params.endDate,
  });
  if (err) throw new Error(err);

  const cleanTitle = params.title.trim().slice(0, 80);
  const cleanName = params.actorName.trim().slice(0, 100) || 'ম্যানেজার';
  const ref = doc(collection(db, 'messes', params.messId, 'messClosures'));

  await setDoc(ref, {
    messId: params.messId,
    title: cleanTitle,
    startDate: params.startDate,
    endDate: params.endDate,
    skipBazarDuty: Boolean(params.skipBazarDuty),
    createdBy: params.actorUid,
    createdByName: cleanName,
    createdAt: serverTimestamp(),
  });

  const dateLabel =
    params.startDate === params.endDate
      ? formatDisplayDate(params.startDate)
      : `${formatDisplayDate(params.startDate)} – ${formatDisplayDate(params.endDate)}`;

  if (params.sendNotice) {
    const dutyLine = params.skipBazarDuty ? ' বাজার/ডিউটি এই সময় বাদ থাকবে।' : '';
    try {
      await createNotice({
        messId: params.messId,
        actorUid: params.actorUid,
        actorName: cleanName,
        actorRole: 'manager',
        title: `মেস বন্ধ: ${cleanTitle}`,
        body: `${dateLabel} তারিখে মেস বন্ধ থাকবে। এই দিনগুলোতে ডিফল্টভাবে মিল বন্ধ থাকবে (প্রয়োজনে সদস্য নিজের মিল অন করতে পারবেন)।${dutyLine}`,
        pinned: true,
        expiresAt: params.endDate,
      });
    } catch {
      // Closure saved even if notice creation fails
    }
  }

  await appendAuditLog(params.messId, {
    actorUid: params.actorUid,
    actorName: cleanName,
    actorRole: 'manager',
    type: 'settings',
    text: `মেস বন্ধের তারিখ যোগ করেছেন: ${cleanTitle} (${dateLabel})`,
    after: params.skipBazarDuty ? 'মিল ডিফল্ট অফ · ডিউটি বাদ' : 'মিল ডিফল্ট অফ',
  });

  return ref.id;
}

export async function deleteMessClosure(params: {
  messId: string;
  closureId: string;
  closureTitle: string;
  actorUid: string;
  actorName: string;
}): Promise<void> {
  await deleteDoc(doc(db, 'messes', params.messId, 'messClosures', params.closureId));
  await appendAuditLog(params.messId, {
    actorUid: params.actorUid,
    actorName: params.actorName.trim().slice(0, 100) || 'ম্যানেজার',
    actorRole: 'manager',
    type: 'settings',
    text: `মেস বন্ধের তারিখ বাতিল করেছেন: ${params.closureTitle}`,
    after: 'বাতিল',
  });
}

/**
 * Saves optional Ramadan mode (slot labels + manager-configured weights).
 * Also syncs existing `mess.mealSettings.weights` when enabled so হিসাব formula remains unchanged.
 */
export async function saveRamadanSettings(params: {
  messId: string;
  actorUid: string;
  actorName: string;
  currentMealSettings: MealSettings | undefined;
  settings: RamadanSettings;
}): Promise<void> {
  const clean = normalizeRamadanSettings(params.settings);
  if (clean.startDate && clean.endDate && clean.endDate < clean.startDate) {
    throw new Error('রমজানের শেষ তারিখ শুরুর তারিখের আগে হতে পারবে না।');
  }

  await setDoc(doc(db, 'messes', params.messId, 'calendarSettings', 'main'), {
    messId: params.messId,
    enabled: clean.enabled,
    startDate: clean.startDate,
    endDate: clean.endDate,
    sehriLabelBn: clean.sehriLabelBn,
    iftarLabelBn: clean.iftarLabelBn,
    dinnerLabelBn: clean.dinnerLabelBn,
    weights: clean.weights,
    updatedBy: params.actorUid,
    updatedAt: serverTimestamp(),
  });

  if (clean.enabled) {
    const base = normalizeMealSettings(params.currentMealSettings);
    const nextMealSettings: MealSettings = {
      ...base,
      weights: {
        breakfast: clean.weights.breakfast,
        lunch: clean.weights.lunch,
        dinner: clean.weights.dinner,
      },
    };
    await updateMessMealSettings(params.messId, nextMealSettings);
  }

  await appendAuditLog(params.messId, {
    actorUid: params.actorUid,
    actorName: params.actorName.trim().slice(0, 100) || 'ম্যানেজার',
    actorRole: 'manager',
    type: 'settings',
    text: clean.enabled
      ? `রমজান মোড চালু করেছেন (${clean.sehriLabelBn}/${clean.iftarLabelBn}/${clean.dinnerLabelBn})`
      : 'রমজান মোড বন্ধ করেছেন',
    after: `ওজন: ${clean.weights.breakfast}/${clean.weights.lunch}/${clean.weights.dinner}`,
  });
}
