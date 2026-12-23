import { describe, expect, it, vi } from "vitest";
import { checkMany, checkPhone, createMemoryCache, customProvider, httpProvider, normalizePhone, type Cache, type CheckResult, type Counts } from "../src/index.js";

const PHONE = "01712345678";
const p = (name: string, counts: Counts) => customProvider(name, () => counts);
const good = { total: 10, delivered: 7, cancelled: 3 };

describe("cache", () => {
  it("scores a cached history with the thresholds of the current call", async () => {
    const lookup = vi.fn(() => good);
    const base = { providers: [customProvider("a", lookup)], cache: createMemoryCache() };
    expect((await checkPhone(PHONE, base)).risk).toBe("medium");
    expect((await checkPhone(PHONE, { ...base, thresholds: { low: 0.7 } })).risk).toBe("low");
    expect((await checkPhone(PHONE, { ...base, minOrders: 50 })).risk).toBe("unknown");
    expect(lookup).toHaveBeenCalledTimes(1);
  });
  it("does not reuse a result from other providers", async () => {
    const cache = createMemoryCache();
    await checkPhone(PHONE, { providers: [p("a", good)], cache });
    const r = await checkPhone(PHONE, { providers: [p("b", { total: 4, delivered: 4, cancelled: 0 })], cache });
    expect(r.total).toBe(4);
  });
  it("works with an async store such as Redis", async () => {
    const store = new Map<string, string>();
    const cache: Cache = {
      get: async (k) => (store.has(k) ? (JSON.parse(store.get(k) as string) as CheckResult) : null),
      set: async (k, v) => void store.set(k, JSON.stringify(v)),
    };
    const lookup = vi.fn(() => good);
    const opts = { providers: [customProvider("a", lookup)], cache };
    const first = await checkPhone(PHONE, opts);
    expect(await checkPhone(PHONE, opts)).toEqual(first);
    expect(lookup).toHaveBeenCalledTimes(1);
  });
  it("survives a cache that fails", async () => {
    const cache: Cache = { get: async () => { throw new Error("redis down"); }, set: () => { throw new Error("redis down"); } };
    expect((await checkPhone(PHONE, { providers: [p("a", good)], cache })).total).toBe(10);
  });
  it("keeps other entries when an existing key is refreshed in a full cache", () => {
    const cache = createMemoryCache(1000, 2);
    const v = {} as CheckResult;
    cache.set("a", v);
    cache.set("b", v);
    cache.set("b", v);
    expect(cache.get("a")).toBe(v);
    cache.set("c", v);
    expect([cache.get("a"), cache.get("b"), cache.get("c")]).toEqual([undefined, v, v]);
  });
});

describe("scoring", () => {
  it("ignores thresholds that are undefined", async () => {
    const r = await checkPhone(PHONE, { providers: [p("a", { total: 10, delivered: 9, cancelled: 1 })], thresholds: { low: undefined, medium: undefined } as never });
    expect(r.risk).toBe("low");
  });
  it("leaves pending orders out of the success rate", async () => {
    const r = await checkPhone(PHONE, { providers: [p("a", { total: 10, delivered: 5, cancelled: 0, pending: 5 })] });
    expect(r).toMatchObject({ total: 10, pending: 5, successRate: 1, risk: "low" });
    expect(r.reasons.join(" ")).toMatch(/5 order\(s\) still on the way/);
  });
  it("is unknown when every order is still on the way", async () => {
    const r = await checkPhone(PHONE, { providers: [p("a", { total: 4, delivered: 0, cancelled: 0, pending: 4 })] });
    expect(r).toMatchObject({ risk: "unknown", successRate: null });
  });
  it("rejects counts that add up to more than the total", async () => {
    const r = await checkPhone(PHONE, { providers: [p("a", { total: 10, delivered: 8, cancelled: 8 })] });
    expect(r.providers[0]).toMatchObject({ ok: false, error: "a: counts exceed total" });
  });
});

describe("retries", () => {
  const map = (j: any) => j as Counts;
  const http = (statuses: number[], headers?: any) => {
    const f = vi.fn(async (_url: string, _init?: RequestInit) => {
      const status = statuses.shift() ?? 200;
      return new Response(JSON.stringify(good), { status });
    });
    return { f, provider: httpProvider({ name: "api", url: (ph) => `https://x.test/${ph}`, map, headers, fetch: f as never }) };
  };
  it("does not retry by default", async () => {
    const { f, provider } = http([503]);
    expect((await checkPhone(PHONE, { providers: [provider] })).providers[0]?.error).toBe("api: HTTP 503");
    expect(f).toHaveBeenCalledTimes(1);
  });
  it("retries 5xx and 429, then succeeds", async () => {
    const { f, provider } = http([503, 429]);
    expect((await checkPhone(PHONE, { providers: [provider], retries: 2, retryDelayMs: 1 })).total).toBe(10);
    expect(f).toHaveBeenCalledTimes(3);
  });
  it("does not retry a 401 or invalid counts", async () => {
    const { f, provider } = http([401]);
    await checkPhone(PHONE, { providers: [provider], retries: 3, retryDelayMs: 1 });
    expect(f).toHaveBeenCalledTimes(1);
    const bad = vi.fn(() => ({ total: 1, delivered: 5, cancelled: 0 }));
    await checkPhone(PHONE, { providers: [customProvider("b", bad)], retries: 3, retryDelayMs: 1 });
    expect(bad).toHaveBeenCalledTimes(1);
  });
  it("keeps the timeout as the limit for all attempts together", async () => {
    const fail = vi.fn(() => { throw new Error("down"); });
    const started = Date.now();
    const r = await checkPhone(PHONE, { providers: [customProvider("a", fail)], retries: 50, retryDelayMs: 20, timeoutMs: 100 });
    expect(r.providers[0]?.error).toMatch(/timed out after 100ms/);
    expect(Date.now() - started).toBeLessThan(1000);
    const calls = fail.mock.calls.length;
    await new Promise((res) => setTimeout(res, 200));
    expect(fail.mock.calls.length).toBe(calls);
  });
  it("says timed out when the request itself is aborted", async () => {
    const f = (_u: string, init: RequestInit) => new Promise((_, rej) => init.signal?.addEventListener("abort", () => rej(new Error("aborted"))));
    const r = await checkPhone(PHONE, { providers: [httpProvider({ name: "api", url: () => "https://x.test", map, fetch: f as never })], timeoutMs: 20 });
    expect(r.providers[0]?.error).toMatch(/timed out/);
  });
  it("asks for headers on every request when they are a function", async () => {
    let n = 0;
    const { f, provider } = http([], async () => ({ authorization: `Bearer ${++n}` }));
    await checkPhone(PHONE, { providers: [provider] });
    await checkPhone(PHONE, { providers: [provider] });
    expect(f.mock.calls.map((c) => (c[1]?.headers as Record<string, string>).authorization)).toEqual(["Bearer 1", "Bearer 2"]);
  });
});

describe("checkMany", () => {
  it("looks up a repeated number once, in any format, and keeps the order", async () => {
    const lookup = vi.fn(() => good);
    const input = [PHONE, "bad", "+8801712345678", "01812345678", "bad"];
    const out = await checkMany(input, { providers: [customProvider("a", lookup)] });
    expect(lookup).toHaveBeenCalledTimes(2);
    expect(out.map((o) => o.input)).toEqual(input);
    expect(out.map((o) => !!o.error)).toEqual([false, true, false, false, true]);
  });
  it("returns an empty list for no numbers", async () => {
    expect(await checkMany([], { providers: [p("a", good)] })).toEqual([]);
  });
});

describe("normalizePhone", () => {
  it.each(["008801712345678", "00880 1712-345678", "০০৮৮০১৭১২৩৪৫৬৭৮"])("accepts %s", (i) => expect(normalizePhone(i)).toBe(PHONE));
  it("still rejects a wrong 00880 number", () => expect(normalizePhone("0088012345")).toBeNull());
});
