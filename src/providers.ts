import type { Counts, Provider } from "./types.js";

export interface HttpProviderOptions {
  name: string;
  /** Build the request URL for a normalized phone (01XXXXXXXXX). */
  url: (phone: string) => string;
  method?: "GET" | "POST";
  headers?: Record<string, string>;
  /** Optional JSON body for POST requests. */
  body?: (phone: string) => unknown;
  /** Map the JSON response to counts. */
  map: (json: unknown) => Counts;
  fetch?: typeof fetch;
}

/**
 * Generic adapter for any JSON endpoint you are authorized to call (a courier's official API,
 * your own backend, an aggregator you pay for). You supply the URL, credentials and response mapping.
 */
export function httpProvider(opts: HttpProviderOptions): Provider {
  const doFetch = opts.fetch ?? fetch;
  return {
    name: opts.name,
    async lookup(phone, { signal }) {
      const method = opts.method ?? "GET";
      const res = await doFetch(opts.url(phone), {
        method,
        signal,
        headers: { accept: "application/json", ...(method === "POST" ? { "content-type": "application/json" } : {}), ...opts.headers },
        body: method === "POST" && opts.body ? JSON.stringify(opts.body(phone)) : undefined,
      });
      if (!res.ok) throw new Error(`${opts.name}: HTTP ${res.status}`);
      return validateCounts(opts.map(await res.json()), opts.name);
    },
  };
}

/** Provider backed by your own function, e.g. a query against your orders database. */
export function customProvider(name: string, lookup: (phone: string) => Promise<Counts> | Counts): Provider {
  return { name, async lookup(phone) { return validateCounts(await lookup(phone), name); } };
}

export function validateCounts(c: Counts, name: string): Counts {
  const ok = (n: unknown) => typeof n === "number" && Number.isInteger(n) && n >= 0;
  if (!c || !ok(c.total) || !ok(c.delivered) || !ok(c.cancelled)) throw new Error(`${name}: invalid counts returned`);
  if (c.delivered > c.total || c.cancelled > c.total) throw new Error(`${name}: counts exceed total`);
  return { total: c.total, delivered: c.delivered, cancelled: c.cancelled };
}
