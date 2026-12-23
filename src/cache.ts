import type { CheckResult, MemoryCache } from "./types.js";

/** Small in-memory TTL cache. Default TTL 10 minutes. */
export function createMemoryCache(ttlMs = 10 * 60 * 1000, maxEntries = 1000): MemoryCache {
  const store = new Map<string, { at: number; value: CheckResult }>();
  return {
    get(key) {
      const hit = store.get(key);
      if (!hit) return undefined;
      if (Date.now() - hit.at > ttlMs) {
        store.delete(key);
        return undefined;
      }
      return hit.value;
    },
    set(key, value) {
      // delete first, so that a refreshed key moves to the end and does not push out another entry
      store.delete(key);
      if (store.size >= maxEntries) {
        const oldest = store.keys().next().value;
        if (oldest !== undefined) store.delete(oldest);
      }
      store.set(key, { at: Date.now(), value });
    },
  };
}
