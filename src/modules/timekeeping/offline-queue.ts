/** Tiny IndexedDB queue for punches made without a connection (field sites). */
const DB = "pinta-offline";
const STORE = "punches";

export interface QueuedPunch {
  id?: number;
  type: "IN" | "OUT";
  deviceTime: string;
  lat?: number;
  lng?: number;
  accuracyM?: number;
}

function open(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(STORE, { keyPath: "id", autoIncrement: true });
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function tx<T>(mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await open();
  return new Promise((resolve, reject) => {
    const r = fn(db.transaction(STORE, mode).objectStore(STORE));
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error);
  });
}

export const queuePunch = (p: QueuedPunch) => tx("readwrite", (s) => s.add(p));
export const queuedPunches = () => tx<QueuedPunch[]>("readonly", (s) => s.getAll() as IDBRequest<QueuedPunch[]>);
export const removeQueued = (id: number) => tx("readwrite", (s) => s.delete(id));
