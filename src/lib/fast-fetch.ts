// Lightweight in-memory stale-while-revalidate (SWR) cache for instant page switches.
// Shows cached data immediately (0ms) and silently refreshes from the API in the background.

interface CacheEntry<T> {
  data: T;
  timestamp: number;
}

const store = new Map<string, CacheEntry<unknown>>();
const DEFAULT_TTL_MS = 20_000; // 20s fresh window

export function getCached<T>(key: string): T | null {
  const entry = store.get(key);
  if (!entry) return null;
  return entry.data as T;
}

export function isFresh(key: string, ttlMs = DEFAULT_TTL_MS): boolean {
  const entry = store.get(key);
  if (!entry) return false;
  return Date.now() - entry.timestamp < ttlMs;
}

export function setCached<T>(key: string, data: T): void {
  store.set(key, { data, timestamp: Date.now() });
}

export function invalidateCache(prefix?: string): void {
  if (!prefix) {
    store.clear();
    return;
  }
  for (const key of store.keys()) {
    if (key.startsWith(prefix)) {
      store.delete(key);
    }
  }
}

export async function fastFetchJson<T>(
  url: string,
  options?: { force?: boolean; ttlMs?: number }
): Promise<T> {
  if (!options?.force && isFresh(url, options?.ttlMs)) {
    const cached = getCached<T>(url);
    if (cached !== null) return cached;
  }

  const res = await fetch(url, { cache: 'no-store' });
  const json = await res.json();
  if (!res.ok) {
    throw new Error(json?.error || `Request failed (${res.status})`);
  }
  setCached(url, json as T);
  return json as T;
}
