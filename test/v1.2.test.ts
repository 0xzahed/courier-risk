import { describe, expect, it } from "vitest";
import { checkPhone, createMemoryCache, customProvider, type Counts } from "../src/index.js";

const PHONE = "01712345678";
const p = (name: string, counts: Counts) => customProvider(name, () => counts);
const down = (name: string) => customProvider(name, () => { throw new Error("down"); });
const shop = p("shop", { total: 10, delivered: 9, cancelled: 1 });
const courier = p("courier", { total: 4, delivered: 1, cancelled: 3 });

describe("combine", () => {
  it("adds the providers up by default", async () => {
    expect(await checkPhone(PHONE, { providers: [shop, courier] })).toMatchObject({ total: 14, delivered: 10, cancelled: 4 });
  });
  it("counts only the largest provider when they overlap", async () => {
    const r = await checkPhone(PHONE, { providers: [courier, shop], combine: "largest" });
    expect(r).toMatchObject({ total: 10, delivered: 9, cancelled: 1, successRate: 0.9, risk: "low" });
    expect(r.providers).toHaveLength(2);
    expect(r.reasons.join(" ")).toContain("Only the orders from shop were counted");
  });
  it("does not mention an overlap when one provider has orders", async () => {
    const r = await checkPhone(PHONE, { providers: [p("empty", { total: 0, delivered: 0, cancelled: 0 }), shop], combine: "largest" });
    expect(r.total).toBe(10);
    expect(r.reasons.join(" ")).not.toContain("overlap");
  });
  it("ignores a failed provider", async () => {
    expect((await checkPhone(PHONE, { providers: [down("x"), courier], combine: "largest" })).total).toBe(4);
  });
  it("can be changed on a cached history", async () => {
    const cache = createMemoryCache();
    await checkPhone(PHONE, { providers: [shop, courier], cache });
    expect((await checkPhone(PHONE, { providers: [shop, courier], cache, combine: "largest" })).total).toBe(10);
  });
  it("rejects an unknown value", async () => {
    await expect(checkPhone(PHONE, { providers: [shop], combine: "max" as never })).rejects.toThrow(TypeError);
  });
});

describe("failed providers", () => {
  it("does not claim that a number has no orders when every provider failed", async () => {
    const r = await checkPhone(PHONE, { providers: [down("a"), down("b")] });
    expect(r).toMatchObject({ total: 0, successRate: null, risk: "unknown" });
    expect(r.reasons[0]).toMatch(/could not be loaded/);
    expect(r.reasons.join(" ")).not.toMatch(/No order history found/);
    expect(r.reasons.join(" ")).toMatch(/2 of 2 provider\(s\) failed: a, b/);
  });
  it("still says so when a provider answered with no orders", async () => {
    const r = await checkPhone(PHONE, { providers: [down("a"), p("b", { total: 0, delivered: 0, cancelled: 0 })] });
    expect(r.reasons[0]).toMatch(/No order history found/);
  });
});
