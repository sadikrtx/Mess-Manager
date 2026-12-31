import * as RealFs from 'firebase/firestore';
import { demoFs, isDemoRefOrQuery } from './demoFirestoreDb';
import { isDemoMode } from './demoState';

export * from 'firebase/firestore';

function isDemoConstraint(x: unknown): boolean {
  return Boolean(
    x &&
      typeof x === 'object' &&
      'type' in x &&
      ['where', 'orderBy', 'limit', 'startAfter'].includes(
        String((x as { type?: unknown }).type)
      ) &&
      !('__PRIVATE' in x) &&
      !('_query' in x)
  );
}

export const collection = ((...args: unknown[]) => {
  if (isDemoMode() || isDemoRefOrQuery(args[0])) {
    return demoFs.collection(args[0], ...(args.slice(1) as string[]));
  }
  return (RealFs.collection as (...a: unknown[]) => unknown)(...args);
}) as typeof RealFs.collection;

export const doc = ((...args: unknown[]) => {
  if (isDemoMode() || isDemoRefOrQuery(args[0])) {
    return demoFs.doc(args[0], ...(args.slice(1) as string[]));
  }
  return (RealFs.doc as (...a: unknown[]) => unknown)(...args);
}) as typeof RealFs.doc;

export const where = ((fieldPath: unknown, opStr: unknown, value: unknown) => {
  if (isDemoMode()) {
    return demoFs.where(String(fieldPath), String(opStr), value);
  }
  return (RealFs.where as (...a: unknown[]) => unknown)(fieldPath, opStr, value);
}) as typeof RealFs.where;

export const orderBy = ((fieldPath: unknown, directionStr?: unknown) => {
  if (isDemoMode()) {
    return demoFs.orderBy(String(fieldPath), directionStr === 'desc' ? 'desc' : 'asc');
  }
  return (RealFs.orderBy as (...a: unknown[]) => unknown)(fieldPath, directionStr);
}) as typeof RealFs.orderBy;

export const limit = ((limitNum: number) => {
  if (isDemoMode()) {
    return demoFs.limit(limitNum);
  }
  return RealFs.limit(limitNum);
}) as typeof RealFs.limit;

export const startAfter = ((...args: unknown[]) => {
  if (isDemoMode()) {
    return demoFs.startAfter(args[0]);
  }
  return (RealFs.startAfter as (...a: unknown[]) => unknown)(...args);
}) as typeof RealFs.startAfter;

export const query = ((base: unknown, ...constraints: unknown[]) => {
  if (isDemoMode() || isDemoRefOrQuery(base) || constraints.some(isDemoConstraint)) {
    return demoFs.query(base as Parameters<typeof demoFs.query>[0], ...constraints);
  }
  return (RealFs.query as (...a: unknown[]) => unknown)(base, ...constraints);
}) as typeof RealFs.query;

export const getDoc = ((ref: unknown) => {
  if (isDemoRefOrQuery(ref)) return demoFs.getDoc(ref as Parameters<typeof demoFs.getDoc>[0]);
  if (isDemoMode()) return demoFs.getDoc(ref as Parameters<typeof demoFs.getDoc>[0]);
  return (RealFs.getDoc as (...a: unknown[]) => unknown)(ref);
}) as typeof RealFs.getDoc;

export const getDocFromServer = ((ref: unknown) => {
  if (isDemoRefOrQuery(ref) || isDemoMode()) {
    return demoFs.getDocFromServer(ref as Parameters<typeof demoFs.getDocFromServer>[0]);
  }
  return (RealFs.getDocFromServer as (...a: unknown[]) => unknown)(ref);
}) as typeof RealFs.getDocFromServer;

export const getDocs = ((q: unknown) => {
  if (isDemoRefOrQuery(q) || isDemoMode()) {
    return demoFs.getDocs(q as Parameters<typeof demoFs.getDocs>[0]);
  }
  return (RealFs.getDocs as (...a: unknown[]) => unknown)(q);
}) as typeof RealFs.getDocs;

export const getDocsFromServer = ((q: unknown) => {
  if (isDemoRefOrQuery(q) || isDemoMode()) {
    return demoFs.getDocsFromServer(q as Parameters<typeof demoFs.getDocsFromServer>[0]);
  }
  return (RealFs.getDocsFromServer as (...a: unknown[]) => unknown)(q);
}) as typeof RealFs.getDocsFromServer;

export const getCountFromServer = ((q: unknown) => {
  if (isDemoRefOrQuery(q) || isDemoMode()) {
    return demoFs.getCountFromServer(q as Parameters<typeof demoFs.getCountFromServer>[0]);
  }
  return (RealFs.getCountFromServer as (...a: unknown[]) => unknown)(q);
}) as typeof RealFs.getCountFromServer;

export const setDoc = ((ref: unknown, data: unknown, options?: unknown) => {
  if (isDemoRefOrQuery(ref) || isDemoMode()) {
    return demoFs.setDoc(
      ref as Parameters<typeof demoFs.setDoc>[0],
      data as Record<string, unknown>,
      options as { merge?: boolean } | undefined
    );
  }
  return (RealFs.setDoc as (...a: unknown[]) => unknown)(ref, data, options);
}) as typeof RealFs.setDoc;

export const addDoc = ((colRef: unknown, data: unknown) => {
  if (isDemoRefOrQuery(colRef) || isDemoMode()) {
    return demoFs.addDoc(
      colRef as Parameters<typeof demoFs.addDoc>[0],
      data as Record<string, unknown>
    );
  }
  return (RealFs.addDoc as (...a: unknown[]) => unknown)(colRef, data);
}) as typeof RealFs.addDoc;

export const updateDoc = ((ref: unknown, ...args: unknown[]) => {
  if (isDemoRefOrQuery(ref) || isDemoMode()) {
    return demoFs.updateDoc(
      ref as Parameters<typeof demoFs.updateDoc>[0],
      args[0] as Record<string, unknown>,
      ...args.slice(1)
    );
  }
  return (RealFs.updateDoc as (...a: unknown[]) => unknown)(ref, ...args);
}) as typeof RealFs.updateDoc;

export const deleteDoc = ((ref: unknown) => {
  if (isDemoRefOrQuery(ref) || isDemoMode()) {
    return demoFs.deleteDoc(ref as Parameters<typeof demoFs.deleteDoc>[0]);
  }
  return (RealFs.deleteDoc as (...a: unknown[]) => unknown)(ref);
}) as typeof RealFs.deleteDoc;

export const onSnapshot = ((...args: unknown[]) => {
  if (isDemoRefOrQuery(args[0]) || isDemoMode()) {
    return demoFs.onSnapshot(
      args[0] as Parameters<typeof demoFs.onSnapshot>[0],
      args[1],
      args[2]
    );
  }
  return (RealFs.onSnapshot as (...a: unknown[]) => unknown)(...args);
}) as typeof RealFs.onSnapshot;

export const writeBatch = ((firestore: unknown) => {
  if (isDemoMode()) return demoFs.writeBatch();
  return (RealFs.writeBatch as (...a: unknown[]) => unknown)(firestore);
}) as typeof RealFs.writeBatch;

export const runTransaction = ((firestore: unknown, updateFn: unknown, options?: unknown) => {
  if (isDemoMode()) {
    return demoFs.runTransaction(
      updateFn as Parameters<typeof demoFs.runTransaction>[0]
    );
  }
  return (RealFs.runTransaction as (...a: unknown[]) => unknown)(firestore, updateFn, options);
}) as typeof RealFs.runTransaction;

export const serverTimestamp = (() => {
  if (isDemoMode()) return demoFs.serverTimestamp();
  return RealFs.serverTimestamp();
}) as typeof RealFs.serverTimestamp;

export const increment = ((n: number) => {
  if (isDemoMode()) return demoFs.increment(n);
  return RealFs.increment(n);
}) as typeof RealFs.increment;

export const arrayUnion = ((...elements: unknown[]) => {
  if (isDemoMode()) return demoFs.arrayUnion(...elements);
  return (RealFs.arrayUnion as (...a: unknown[]) => unknown)(...elements);
}) as typeof RealFs.arrayUnion;

export const waitForPendingWrites = ((firestore: unknown) => {
  if (isDemoMode()) return demoFs.waitForPendingWrites();
  return (RealFs.waitForPendingWrites as (...a: unknown[]) => unknown)(firestore);
}) as typeof RealFs.waitForPendingWrites;
