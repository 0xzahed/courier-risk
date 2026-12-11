import { describe, expect, it, vi } from "vitest";
import { checkMany, checkPhone, createMemoryCache, customProvider, httpProvider, isValidPhone, normalizePhone } from "../src/index.js";

describe("normalizePhone", () => {
  it.each([
    ["01712345678", "01712345678"],
    ["+8801712345678", "01712345678"],
    ["8801712345678", "01712345678"],
    ["017-1234 5678", "01712345678"],
    ["১৭১২৩৪৫৬৭৮", "01712345678"],
    ["০১৭১২৩৪৫৬৭৮", "01712345678"],
  ])("%s -> %s", (i, o) => expect(normalizePhone(i)).toBe(o));
  it.each(["", "0121234567", "01212345678", "123", "0171234567", "abc"])("rejects %s", (i) => {
    expect(normalizePhone(i)).toBeNull();
    expect(isValidPhone(i)).toBe(false);
  });
});

const p = (name: string, total: number, delivered: number, cancelled = total - delivered) =>
  customProvider(name, () => ({ total, delivered, cancelled }));

describe("checkPhone", () => {
  it("aggregates providers and scores low risk", async () => {
    const r = await checkPhone("01712345678", { providers: [p("a", 10, 10), p("b", 5, 4)] });
    expect(r).toMatchObject({ total: 15, delivered: 14, risk: "low" });
  });
  it("scores medium and high", async () => {
    expect((await checkPhone("01712345678", { providers: [p("a", 10, 7)] })).risk).toBe("medium");
    expect((await checkPhone("01712345678", { providers: [p("a", 10, 3)] })).risk).toBe("high");
  });
  it("unknown when too few orders or none", async () => {
    expect((await checkPhone("01712345678", { providers: [p("a", 2, 0)] })).risk).toBe("unknown");
    const none = await checkPhone("01712345678", { providers: [p("a", 0, 0)] });
    expect(none.risk).toBe("unknown");
    expect(none.successRate).toBeNull();
  });
  it("respects custom thresholds and minOrders", async () => {
    const r = await checkPhone("01712345678", { providers: [p("a", 2, 1)], minOrders: 1, thresholds: { low: 0.9, medium: 0.4 } });
    expect(r.risk).toBe("medium");
  });
  it("isolates provider failures", async () => {
    const bad = customProvider("bad", () => { throw new Error("boom"); });
    const r = await checkPhone("01712345678", { providers: [bad, p("a", 10, 10)] });
    expect(r.risk).toBe("low");
    expect(r.providers.find((x) => x.name === "bad")).toMatchObject({ ok: false, error: "boom" });
    expect(r.reasons.join(" ")).toMatch(/1 of 2 provider/);
  });
  it("times out slow providers", async () => {
    const slow = { name: "slow", lookup: () => new Promise<never>(() => {}) };
    const r = await checkPhone("01712345678", { providers: [slow], timeoutMs: 20 });
    expect(r.providers[0]).toMatchObject({ ok: false });
    expect(r.providers[0]?.error).toMatch(/timed out/);
  });
  it("rejects invalid input and empty providers", async () => {
    await expect(checkPhone("123", { providers: [p("a", 1, 1)] })).rejects.toThrow(/Invalid/);
    await expect(checkPhone("01712345678", { providers: [] })).rejects.toThrow(/provider/);
  });
  it("rejects invalid counts from a provider", async () => {
    const r = await checkPhone("01712345678", { providers: [customProvider("x", () => ({ total: 1, delivered: 5, cancelled: 0 }))] });
    expect(r.providers[0]?.ok).toBe(false);
  });
  it("caches only complete results", async () => {
    const fn = vi.fn(() => ({ total: 5, delivered: 5, cancelled: 0 }));
    const cache = createMemoryCache();
    const opts = { providers: [customProvider("a", fn)], cache };
    await checkPhone("01712345678", opts);
    await checkPhone("+8801712345678", opts);
    expect(fn).toHaveBeenCalledTimes(1);
    const bad = vi.fn(() => { throw new Error("x"); });
    const cache2 = createMemoryCache();
    await checkPhone("01712345678", { providers: [customProvider("b", bad)], cache: cache2 });
    await checkPhone("01712345678", { providers: [customProvider("b", bad)], cache: cache2 });
    expect(bad).toHaveBeenCalledTimes(2);
  });
});

describe("checkMany", () => {
  it("keeps order and reports invalid numbers", async () => {
    const out = await checkMany(["01712345678", "bad", "01812345678"], { providers: [p("a", 4, 4)] }, 2);
    expect(out.map((o) => o.input)).toEqual(["01712345678", "bad", "01812345678"]);
    expect(out[1]?.error).toMatch(/Invalid/);
    expect(out[2]?.result?.risk).toBe("low");
  });
});

describe("httpProvider", () => {
  const map = (j: any) => ({ total: j.t, delivered: j.d, cancelled: j.c });
  it("calls the endpoint and maps the response", async () => {
    const f = vi.fn(async () => new Response(JSON.stringify({ t: 5, d: 4, c: 1 }), { status: 200 }));
    const prov = httpProvider({ name: "api", url: (ph) => `https://x.test/${ph}`, headers: { "api-key": "k" }, map, fetch: f as any });
    const r = await checkPhone("+8801712345678", { providers: [prov] });
    expect(f).toHaveBeenCalledWith("https://x.test/01712345678", expect.objectContaining({ method: "GET" }));
    expect(r.total).toBe(5);
  });
  it("fails on non-2xx", async () => {
    const f = async () => new Response("no", { status: 401 });
    const r = await checkPhone("01712345678", { providers: [httpProvider({ name: "api", url: () => "https://x.test", map, fetch: f as any })] });
    expect(r.providers[0]?.error).toMatch(/HTTP 401/);
  });
});
