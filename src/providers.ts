import type { Counts, Provider } from "./types.js";

type Headers = Record<string, string>;

export interface HttpProviderOptions {
  name: string;
  /** Build the request URL for a normalized phone (01XXXXXXXXX). */
  url: (phone: string) => string;
  method?: "GET" | "POST";
  /** Fixed headers, or a function that returns them for each request (for example to refresh an expiring token). */
  headers?: Headers | (() => Headers | Promise<Headers>);
  /** Optional JSON body for POST requests. */
  body?: (phone: string) => unknown;
  /** Map the JSON response to counts. */
  map: (json: unknown) => Counts;
  fetch?: typeof fetch;
}

/** An error that would be the same on every attempt, so retrying it is pointless. */
export class PermanentError extends Error {}

const RETRYABLE_STATUS = (status: number) => status === 408 || status === 429 || status >= 500;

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
      const headers = typeof opts.headers === "function" ? await opts.headers() : opts.headers;
      const res = await doFetch(opts.url(phone), {
        method,
        signal,
        headers: { accept: "application/json", ...(method === "POST" ? { "content-type": "application/json" } : {}), ...headers },
        body: method === "POST" && opts.body ? JSON.stringify(opts.body(phone)) : undefined,
      });
      if (!res.ok) {
        const message = `${opts.name}: HTTP ${res.status}`;
        throw RETRYABLE_STATUS(res.status) ? new Error(message) : new PermanentError(message);
      }
      return validateCounts(opts.map(await res.json()), opts.name);
    },
  };
}

/** Provider backed by your own function, e.g. a query against your orders database. */
export function customProvider(name: string, lookup: (phone: string) => Promise<Counts> | Counts): Provider {
  return { name, async lookup(phone) { return validateCounts(await lookup(phone), name); } };
}

export function validateCounts(c: Counts, name: string): Required<Counts> {
  const ok = (n: unknown) => typeof n === "number" && Number.isInteger(n) && n >= 0;
  if (!c || !ok(c.total) || !ok(c.delivered) || !ok(c.cancelled) || !ok(c.pending ?? 0)) throw new PermanentError(`${name}: invalid counts returned`);
  const pending = c.pending ?? 0;
  if (c.delivered + c.cancelled + pending > c.total) throw new PermanentError(`${name}: counts exceed total`);
  return { total: c.total, delivered: c.delivered, cancelled: c.cancelled, pending };
}
