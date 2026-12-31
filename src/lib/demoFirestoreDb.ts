import { Timestamp } from 'firebase/firestore';
import { buildDemoSeedDocuments } from './demoSeedData';

/**
 * Pure in-memory Firestore engine for Demo Mode.
 *
 * Guarantees:
 * - Zero network calls to Cloud Firestore
 * - Zero reads/writes to real user/mess/admin/feed/analytics collections
 * - Deep clones on every read/write so React state can never mutate stored docs
 * - Full listener notification on set/add/update/delete/batch/transaction
 */

interface DemoRef {
  __isDemoRef: true;
  kind: 'doc' | 'col';
  path: string;
  id: string;
  parentPath: string;
}

interface DemoConstraint {
  type: 'where' | 'orderBy' | 'limit' | 'startAfter';
  field?: string;
  op?: string;
  value?: unknown;
  dir?: 'asc' | 'desc';
  n?: number;
  cursor?: unknown;
}

interface DemoQuery {
  __isDemoQuery: true;
  path: string;
  constraints: DemoConstraint[];
}

interface DemoOp {
  __demoOp: 'serverTimestamp' | 'increment' | 'arrayUnion';
  delta?: number;
  items?: unknown[];
}

type Listener = () => void;

const BLOCKED_PREFIXES = [
  'platform',
  'admin',
  'feedPosts',
  'feedComments',
  'feedReactions',
  'toLetPosts',
  'toLetReports',
  'toLetEnquiries',
  'growthEvents',
  'clientErrorLogs',
  'supportTickets',
  'referralCodes',
  'userReferrals',
  'messPerformanceReports',
];

let store: Map<string, Record<string, unknown>> | null = null;
const collectionListeners = new Map<string, Set<Listener>>();
const docListeners = new Map<string, Set<Listener>>();
let autoIdCounter = 1;

function ensureStore(): Map<string, Record<string, unknown>> {
  if (!store) {
    store = buildDemoSeedDocuments();
  }
  return store;
}

export function resetDemoFirestoreStore(): void {
  store = null;
  autoIdCounter = 1;
  collectionListeners.clear();
  docListeners.clear();
}

export function reseedDemoFirestoreStore(): void {
  store = buildDemoSeedDocuments();
  autoIdCounter = 1;
  notifyAll();
}

function isBlockedPath(path: string): boolean {
  const first = path.split('/')[0] || '';
  return BLOCKED_PREFIXES.some((prefix) => first.startsWith(prefix));
}

function normalizePath(segments: string[]): string {
  return segments
    .join('/')
    .replace(/\/+/g, '/')
    .replace(/^\/|\/$/g, '');
}

function parentPathOf(path: string): string {
  const idx = path.lastIndexOf('/');
  return idx === -1 ? '' : path.slice(0, idx);
}

function idOf(path: string): string {
  const idx = path.lastIndexOf('/');
  return idx === -1 ? path : path.slice(idx + 1);
}

function isDemoOp(v: unknown): v is DemoOp {
  return Boolean(v && typeof v === 'object' && '__demoOp' in v);
}

function cloneValue(val: unknown): unknown {
  if (val === null || val === undefined) return val;
  if (val instanceof Timestamp) {
    return Timestamp.fromMillis(val.toMillis());
  }
  if (Array.isArray(val)) return val.map(cloneValue);
  if (val instanceof Date) return new Date(val.getTime());
  if (typeof val === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(val as Record<string, unknown>)) {
      out[k] = cloneValue(v);
    }
    return out;
  }
  return val;
}

function resolveOps(
  incoming: unknown,
  existing: unknown
): unknown {
  if (isDemoOp(incoming)) {
    if (incoming.__demoOp === 'serverTimestamp') {
      return Timestamp.fromMillis(Date.now());
    }
    if (incoming.__demoOp === 'increment') {
      const base = typeof existing === 'number' && Number.isFinite(existing) ? existing : 0;
      return base + (incoming.delta ?? 0);
    }
    if (incoming.__demoOp === 'arrayUnion') {
      const arr = Array.isArray(existing) ? existing.map(cloneValue) : [];
      for (const item of incoming.items ?? []) {
        const key = JSON.stringify(item);
        if (!arr.some((e) => JSON.stringify(e) === key)) {
          arr.push(cloneValue(item));
        }
      }
      return arr;
    }
  }
  if (incoming instanceof Timestamp) {
    return Timestamp.fromMillis(incoming.toMillis());
  }
  if (Array.isArray(incoming)) {
    return incoming.map((item) => resolveOps(item, undefined));
  }
  if (incoming && typeof incoming === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(incoming as Record<string, unknown>)) {
      out[k] = resolveOps(
        v,
        existing && typeof existing === 'object'
          ? (existing as Record<string, unknown>)[k]
          : undefined
      );
    }
    return out;
  }
  return incoming;
}

function getNestedValue(obj: Record<string, unknown>, field: string): unknown {
  if (field === '__name__') return undefined;
  const parts = field.split('.');
  let cur: unknown = obj;
  for (const part of parts) {
    if (!cur || typeof cur !== 'object') return undefined;
    cur = (cur as Record<string, unknown>)[part];
  }
  return cur;
}

function setNestedValue(
  target: Record<string, unknown>,
  field: string,
  val: unknown
): void {
  const parts = field.split('.');
  let cur: Record<string, unknown> = target;
  for (let i = 0; i < parts.length - 1; i++) {
    const p = parts[i];
    if (!cur[p] || typeof cur[p] !== 'object' || Array.isArray(cur[p])) {
      cur[p] = {};
    } else {
      cur[p] = cloneValue(cur[p]) as Record<string, unknown>;
    }
    cur = cur[p] as Record<string, unknown>;
  }
  const leaf = parts[parts.length - 1];
  cur[leaf] = resolveOps(val, cur[leaf]);
}

function toComparable(val: unknown): number | string | boolean | null {
  if (val === undefined || val === null) return null;
  if (val instanceof Timestamp) return val.toMillis();
  if (val instanceof Date) return val.getTime();
  if (typeof val === 'number' || typeof val === 'string' || typeof val === 'boolean') {
    return val;
  }
  return String(val);
}

function compareValues(a: unknown, b: unknown): number {
  const ca = toComparable(a);
  const cb = toComparable(b);
  if (ca === cb) return 0;
  if (ca === null) return -1;
  if (cb === null) return 1;
  if (typeof ca === 'number' && typeof cb === 'number') return ca - cb;
  return String(ca).localeCompare(String(cb));
}

function matchesWhere(docData: Record<string, unknown>, id: string, c: DemoConstraint): boolean {
  if (!c.field || !c.op) return true;
  const fieldVal = c.field === '__name__' ? id : getNestedValue(docData, c.field);
  const target = c.value;
  switch (c.op) {
    case '==':
      return compareValues(fieldVal, target) === 0;
    case '!=':
      return compareValues(fieldVal, target) !== 0;
    case '<':
      return fieldVal !== undefined && fieldVal !== null && compareValues(fieldVal, target) < 0;
    case '<=':
      return fieldVal !== undefined && fieldVal !== null && compareValues(fieldVal, target) <= 0;
    case '>':
      return fieldVal !== undefined && fieldVal !== null && compareValues(fieldVal, target) > 0;
    case '>=':
      return fieldVal !== undefined && fieldVal !== null && compareValues(fieldVal, target) >= 0;
    case 'in':
      return Array.isArray(target) && target.some((item) => compareValues(fieldVal, item) === 0);
    case 'not-in':
      return Array.isArray(target) && !target.some((item) => compareValues(fieldVal, item) === 0);
    case 'array-contains':
      return Array.isArray(fieldVal) && fieldVal.some((item) => compareValues(item, target) === 0);
    case 'array-contains-any':
      return (
        Array.isArray(fieldVal) &&
        Array.isArray(target) &&
        fieldVal.some((item) => target.some((t) => compareValues(item, t) === 0))
      );
    default:
      return true;
  }
}

function makeDocRef(path: string): DemoRef {
  return {
    __isDemoRef: true,
    kind: 'doc',
    path,
    id: idOf(path),
    parentPath: parentPathOf(path),
  };
}

function makeColRef(path: string): DemoRef {
  return {
    __isDemoRef: true,
    kind: 'col',
    path,
    id: idOf(path),
    parentPath: parentPathOf(path),
  };
}

function makeDocSnap(path: string, data: Record<string, unknown> | undefined) {
  const ref = makeDocRef(path);
  const existsVal = data !== undefined;
  const cloned = existsVal ? (cloneValue(data) as Record<string, unknown>) : undefined;
  return {
    id: ref.id,
    ref,
    exists: () => existsVal,
    data: () => (cloned ? (cloneValue(cloned) as Record<string, unknown>) : undefined),
    get: (field: string) => (cloned ? getNestedValue(cloned, field) : undefined),
    metadata: { hasPendingWrites: false, fromCache: false },
  };
}

function makeQuerySnap(docs: ReturnType<typeof makeDocSnap>[]) {
  return {
    docs,
    empty: docs.length === 0,
    size: docs.length,
    forEach: (cb: (d: ReturnType<typeof makeDocSnap>) => void) => docs.forEach(cb),
    docChanges: () =>
      docs.map((doc, idx) => ({
        type: 'added' as const,
        doc,
        oldIndex: -1,
        newIndex: idx,
      })),
    metadata: { hasPendingWrites: false, fromCache: false },
  };
}

function notifyPath(docPath: string): void {
  const colPath = parentPathOf(docPath);
  const dSet = docListeners.get(docPath);
  if (dSet) {
    Array.from(dSet).forEach((fn) => fn());
  }
  const cSet = collectionListeners.get(colPath);
  if (cSet) {
    Array.from(cSet).forEach((fn) => fn());
  }
}

function notifyAll(): void {
  docListeners.forEach((set) => Array.from(set).forEach((fn) => fn()));
  collectionListeners.forEach((set) => Array.from(set).forEach((fn) => fn()));
}

function runQuery(q: DemoQuery | DemoRef): ReturnType<typeof makeDocSnap>[] {
  if (isBlockedPath(q.path)) return [];
  const s = ensureStore();
  const prefix = `${q.path}/`;
  const results: Array<{ path: string; id: string; data: Record<string, unknown> }> = [];

  s.forEach((data, key) => {
    if (!key.startsWith(prefix)) return;
    const rest = key.slice(prefix.length);
    if (rest.includes('/')) return; // direct children only
    results.push({ path: key, id: rest, data });
  });

  const constraints = (q as DemoQuery).__isDemoQuery ? (q as DemoQuery).constraints : [];
  let filtered = results;
  for (const c of constraints) {
    if (c.type === 'where') {
      filtered = filtered.filter((item) => matchesWhere(item.data, item.id, c));
    }
  }

  const orderConstraints = constraints.filter((c) => c.type === 'orderBy');
  if (orderConstraints.length > 0) {
    filtered = [...filtered].sort((a, b) => {
      for (const oc of orderConstraints) {
        const av = oc.field === '__name__' ? a.id : getNestedValue(a.data, oc.field!);
        const bv = oc.field === '__name__' ? b.id : getNestedValue(b.data, oc.field!);
        const cmp = compareValues(av, bv);
        if (cmp !== 0) return oc.dir === 'desc' ? -cmp : cmp;
      }
      return 0;
    });
  }

  const startAfterConstraint = constraints.find((c) => c.type === 'startAfter');
  if (startAfterConstraint && startAfterConstraint.cursor) {
    const cur = startAfterConstraint.cursor as { id?: string };
    if (cur?.id) {
      const idx = filtered.findIndex((item) => item.id === cur.id);
      if (idx >= 0) filtered = filtered.slice(idx + 1);
    }
  }

  const limitConstraint = constraints.find((c) => c.type === 'limit');
  if (limitConstraint && typeof limitConstraint.n === 'number') {
    filtered = filtered.slice(0, Math.max(0, limitConstraint.n));
  }

  return filtered.map((item) => makeDocSnap(item.path, item.data));
}

function writeSet(path: string, data: Record<string, unknown>, merge?: boolean): void {
  if (isBlockedPath(path)) return;
  const s = ensureStore();
  const prev = s.get(path);
  if (merge && prev) {
    const next = cloneValue(prev) as Record<string, unknown>;
    for (const [k, v] of Object.entries(data)) {
      if (k.includes('.')) {
        setNestedValue(next, k, v);
      } else {
        next[k] = resolveOps(v, next[k]);
      }
    }
    s.set(path, next);
  } else {
    s.set(path, resolveOps(data, undefined) as Record<string, unknown>);
  }
  notifyPath(path);
}

function writeUpdate(path: string, data: Record<string, unknown>): void {
  if (isBlockedPath(path)) return;
  const s = ensureStore();
  const prev = s.get(path);
  const next = prev ? (cloneValue(prev) as Record<string, unknown>) : {};
  for (const [k, v] of Object.entries(data)) {
    setNestedValue(next, k, v);
  }
  s.set(path, next);
  notifyPath(path);
}

function writeDelete(path: string): void {
  if (isBlockedPath(path)) return;
  const s = ensureStore();
  s.delete(path);
  notifyPath(path);
}

function nextAutoId(): string {
  autoIdCounter += 1;
  return `demo_auto_${Date.now()}_${autoIdCounter}`;
}

export function isDemoRefOrQuery(x: unknown): x is DemoRef | DemoQuery {
  return Boolean(
    x && typeof x === 'object' && ('__isDemoRef' in x || '__isDemoQuery' in x)
  );
}

export const demoFs = {
  serverTimestamp: (): DemoOp => ({ __demoOp: 'serverTimestamp' }),
  increment: (delta: number): DemoOp => ({ __demoOp: 'increment', delta }),
  arrayUnion: (...items: unknown[]): DemoOp => ({ __demoOp: 'arrayUnion', items }),
  waitForPendingWrites: async () => undefined,

  collection: (parent: unknown, ...segments: string[]): DemoRef => {
    const base = isDemoRefOrQuery(parent) ? `${parent.path}/` : '';
    return makeColRef(normalizePath([base, ...segments]));
  },

  doc: (parent: unknown, ...segments: string[]): DemoRef => {
    if (isDemoRefOrQuery(parent)) {
      if ('__isDemoRef' in parent && parent.kind === 'col' && segments.length === 0) {
        return makeDocRef(normalizePath([parent.path, nextAutoId()]));
      }
      return makeDocRef(normalizePath([parent.path, ...segments]));
    }
    return makeDocRef(normalizePath(segments));
  },

  where: (field: string, op: string, value: unknown): DemoConstraint => ({
    type: 'where',
    field,
    op,
    value,
  }),

  orderBy: (field: string, dir: 'asc' | 'desc' = 'asc'): DemoConstraint => ({
    type: 'orderBy',
    field,
    dir,
  }),

  limit: (n: number): DemoConstraint => ({
    type: 'limit',
    n,
  }),

  startAfter: (cursor: unknown): DemoConstraint => ({
    type: 'startAfter',
    cursor,
  }),

  query: (base: DemoRef | DemoQuery, ...constraints: unknown[]): DemoQuery => {
    const prevConstraints = (base as DemoQuery).__isDemoQuery
      ? (base as DemoQuery).constraints
      : [];
    const added = constraints.filter(Boolean) as DemoConstraint[];
    return {
      __isDemoQuery: true,
      path: base.path,
      constraints: [...prevConstraints, ...added],
    };
  },

  getDoc: async (ref: DemoRef) => {
    if (isBlockedPath(ref.path)) return makeDocSnap(ref.path, undefined);
    return makeDocSnap(ref.path, ensureStore().get(ref.path));
  },

  getDocFromServer: async (ref: DemoRef) => {
    if (isBlockedPath(ref.path)) return makeDocSnap(ref.path, undefined);
    return makeDocSnap(ref.path, ensureStore().get(ref.path));
  },

  getDocs: async (q: DemoQuery | DemoRef) => makeQuerySnap(runQuery(q)),
  getDocsFromServer: async (q: DemoQuery | DemoRef) => makeQuerySnap(runQuery(q)),

  getCountFromServer: async (q: DemoQuery | DemoRef) => ({
    data: () => ({ count: runQuery(q).length }),
  }),

  setDoc: async (
    ref: DemoRef,
    data: Record<string, unknown>,
    options?: { merge?: boolean }
  ) => {
    writeSet(ref.path, data, Boolean(options?.merge));
  },

  addDoc: async (colRef: DemoRef, data: Record<string, unknown>) => {
    const ref = makeDocRef(normalizePath([colRef.path, nextAutoId()]));
    writeSet(ref.path, data, false);
    return ref;
  },

  updateDoc: async (ref: DemoRef, data: Record<string, unknown>, ...rest: unknown[]) => {
    if (typeof data === 'string') {
      const patch: Record<string, unknown> = { [data]: rest[0] };
      for (let i = 1; i + 1 < rest.length; i += 2) {
        patch[String(rest[i])] = rest[i + 1];
      }
      writeUpdate(ref.path, patch);
      return;
    }
    writeUpdate(ref.path, data);
  },

  deleteDoc: async (ref: DemoRef) => {
    writeDelete(ref.path);
  },

  onSnapshot: (
    target: DemoRef | DemoQuery,
    arg2: unknown,
    arg3?: unknown
  ): (() => void) => {
    const onNext =
      typeof arg2 === 'function'
        ? (arg2 as (snap: unknown) => void)
        : (arg3 as ((snap: unknown) => void) | undefined);

    if (!onNext) return () => {};

    const emitSnap = () => {
      if ((target as DemoRef).kind === 'doc') {
        const p = target.path;
        onNext(makeDocSnap(p, isBlockedPath(p) ? undefined : ensureStore().get(p)));
      } else {
        onNext(makeQuerySnap(runQuery(target)));
      }
    };

    const isDoc = (target as DemoRef).kind === 'doc';
    const map = isDoc ? docListeners : collectionListeners;
    let set = map.get(target.path);
    if (!set) {
      set = new Set();
      map.set(target.path, set);
    }
    set.add(emitSnap);

    let unsubscribed = false;
    queueMicrotask(() => {
      if (!unsubscribed) emitSnap();
    });

    return () => {
      unsubscribed = true;
      const cur = map.get(target.path);
      if (cur) {
        cur.delete(emitSnap);
        if (cur.size === 0) map.delete(target.path);
      }
    };
  },

  writeBatch: () => {
    const ops: Array<() => void> = [];
    return {
      set: (ref: DemoRef, data: Record<string, unknown>, options?: { merge?: boolean }) => {
        ops.push(() => writeSet(ref.path, data, Boolean(options?.merge)));
      },
      update: (ref: DemoRef, data: Record<string, unknown>, ...rest: unknown[]) => {
        ops.push(() => {
          if (typeof data === 'string') {
            const patch: Record<string, unknown> = { [data]: rest[0] };
            for (let i = 1; i + 1 < rest.length; i += 2) {
              patch[String(rest[i])] = rest[i + 1];
            }
            writeUpdate(ref.path, patch);
          } else {
            writeUpdate(ref.path, data);
          }
        });
      },
      delete: (ref: DemoRef) => {
        ops.push(() => writeDelete(ref.path));
      },
      commit: async () => {
        ops.forEach((fn) => fn());
      },
    };
  },

  runTransaction: async <T>(
    updateFn: (tx: {
      get: (ref: DemoRef) => Promise<ReturnType<typeof makeDocSnap>>;
      set: (ref: DemoRef, data: Record<string, unknown>, options?: { merge?: boolean }) => void;
      update: (ref: DemoRef, data: Record<string, unknown>) => void;
      delete: (ref: DemoRef) => void;
    }) => Promise<T>
  ): Promise<T> => {
    const pending: Array<() => void> = [];
    const tx = {
      get: async (ref: DemoRef) => {
        if (isBlockedPath(ref.path)) return makeDocSnap(ref.path, undefined);
        return makeDocSnap(ref.path, ensureStore().get(ref.path));
      },
      set: (ref: DemoRef, data: Record<string, unknown>, options?: { merge?: boolean }) => {
        pending.push(() => writeSet(ref.path, data, Boolean(options?.merge)));
      },
      update: (ref: DemoRef, data: Record<string, unknown>) => {
        pending.push(() => writeUpdate(ref.path, data));
      },
      delete: (ref: DemoRef) => {
        pending.push(() => writeDelete(ref.path));
      },
    };
    const result = await updateFn(tx);
    pending.forEach((fn) => fn());
    return result;
  },
};
