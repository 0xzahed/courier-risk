// Runs against the built package with plain Node, so it also covers Node versions the test runner does not support.
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { test } from "node:test";

const require = createRequire(import.meta.url);
const builds = { esm: await import("@0xzahed/courier-risk"), cjs: require("@0xzahed/courier-risk") };

for (const [format, lib] of Object.entries(builds)) {
  test(`${format}: checks a number through the built package`, async () => {
    const provider = lib.customProvider("db", () => ({ total: 10, delivered: 9, cancelled: 0, pending: 1 }));
    const result = await lib.checkPhone("+8801712345678", { providers: [provider], cache: lib.createMemoryCache(), retries: 1 });
    assert.equal(result.phone, "01712345678");
    assert.equal(result.risk, "low");
    assert.equal(result.successRate, 1);
  });
}
