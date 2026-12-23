type CacheEntry<T> = { ts: number; data: T };
const store = new Map<string, CacheEntry<unknown>>();

export function getCached<T>(key: string, ttlMs: number): T | null {
  const entry = store.get(key);
  if (!entry) return null;
  if (Date.now() - entry.ts > ttlMs) { store.delete(key); return null; }
  return entry.data as T;
}
export function setCached<T>(key: string, data: T) { store.set(key, { ts: Date.now(), data }); }
export function clearCached(key?: string) { if (key) store.delete(key); else store.clear(); }
