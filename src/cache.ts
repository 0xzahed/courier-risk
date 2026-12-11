import type { Cache, CheckResult } from "./types.js";

/** Small in-memory TTL cache. Default TTL 10 minutes. */
export function createMemoryCache(ttlMs = 10 * 60 * 1000, maxEntries = 1000): Cache {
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
      if (store.size >= maxEntries) {
        const oldest = store.keys().next().value;
        if (oldest !== undefined) store.delete(oldest);
      }
      store.set(key, { at: Date.now(), value });
    },
  };
}
