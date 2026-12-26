# @0xzahed/courier-risk

[![npm](https://img.shields.io/npm/v/@0xzahed/courier-risk)](https://www.npmjs.com/package/@0xzahed/courier-risk) [![CI](https://github.com/0xzahed/courier-risk/actions/workflows/ci.yml/badge.svg)](https://github.com/0xzahed/courier-risk/actions) [![license](https://img.shields.io/npm/l/@0xzahed/courier-risk)](LICENSE)

Delivery-history and order-risk checker for Bangladeshi cash-on-delivery shops.
Give it a customer's phone number; it normalizes the number, asks the history sources you configure,
and returns a combined success rate and a `low` / `medium` / `high` / `unknown` risk level.

> **What this is not:** it does **not** ship scrapers and does not log in to courier dashboards.
> Courier panels have no stable public fraud-check API, and scraping them with merchant credentials is fragile and may breach their terms.
> You plug in sources you are allowed to use: an official courier API, your own orders database, or a paid aggregator.

- Zero runtime dependencies, Node 18+, ESM and CommonJS, full TypeScript types
- Phone normalization (`+8801…`, `008801…`, `8801…`, `01…`, Bangla digits)
- Multiple sources in parallel, per-source timeout, a failing source never breaks the check
- Optional retries for network errors, HTTP 408, 429 and 5xx
- Configurable thresholds, minimum-orders rule, memory or async (Redis) cache, batch checking

## Install

```bash
npm install @0xzahed/courier-risk
```

## Usage

```ts
import { checkPhone, customProvider, httpProvider, createMemoryCache } from "@0xzahed/courier-risk";

// 1) Your own orders database
const ownOrders = customProvider("my-db", async (phone) => {
  const rows = await db.query("select status from orders where phone = ?", [phone]);
  return {
    total: rows.length,
    delivered: rows.filter((r) => r.status === "delivered").length,
    cancelled: rows.filter((r) => r.status === "cancelled").length,
    pending: rows.filter((r) => r.status === "shipped").length, // optional, not counted in the success rate
  };
});

// 2) Any JSON endpoint you are authorized to call
const courier = httpProvider({
  name: "my-courier",
  url: (phone) => `https://api.example.com/customers/${phone}/history`,
  headers: { authorization: `Bearer ${process.env.COURIER_TOKEN}` }, // or a function, for tokens that expire
  map: (json: any) => ({ total: json.total, delivered: json.delivered, cancelled: json.cancelled }),
});

const result = await checkPhone("+8801712345678", {
  providers: [ownOrders, courier],
  cache: createMemoryCache(), // optional, 10 min TTL
  retries: 2,                 // optional, off by default
});

console.log(result.risk);         // "low" | "medium" | "high" | "unknown"
console.log(result.successRate);  // 0..1 or null
console.log(result.reasons);      // human-readable explanation
```

### Batch

```ts
import { checkMany } from "@0xzahed/courier-risk";
const rows = await checkMany(["01712345678", "01812345678"], { providers }, 5);
// [{ input, result?: CheckResult, error?: string }, ...] in input order
// a number that appears twice is looked up once
```

### Redis or another shared cache

`get` and `set` may return promises. If the cache is down, the check still runs.

```ts
const cache = {
  get: async (key) => JSON.parse((await redis.get(key)) ?? "null"),
  set: (key, value) => redis.set(key, JSON.stringify(value), "EX", 600),
};
await checkPhone("01712345678", { providers, cache });
```

The key contains the phone number and the provider names, so give every provider its own name.

## Scoring

Success rate = delivered / (total - pending). `minOrders` counts finished orders only.

| Condition | Risk |
| --- | --- |
| no history, or fewer than `minOrders` (default 3) orders | `unknown` |
| success rate ≥ `thresholds.low` (default 0.85) | `low` |
| success rate ≥ `thresholds.medium` (default 0.6) | `medium` |
| otherwise | `high` |

### Several providers

By default the counts of all providers are added up. If the same order can be in two of them, for example your own
database and the courier that delivered it, that order would count twice. Use `combine: "largest"` then: only the provider with the most orders decides the score.

```ts
await checkPhone("01712345678", { providers: [myShop, courier], combine: "largest" });
```

Only successful sources are counted. Failed sources are listed in `result.providers` with an `error`,
and results with any failed source are not cached. If every source failed, the risk is `unknown` and the first reason says that the number was not checked.

## API

- `checkPhone(phone, options)` → `CheckResult` (throws `TypeError` for an invalid number or no providers)
- `checkMany(phones, options, concurrency = 5)`
- `normalizePhone(input)` → `"01XXXXXXXXX" | null`, `isValidPhone(input)`
- `httpProvider({ name, url, method?, headers?, body?, map, fetch? })`
- `customProvider(name, lookupFn)`
- `createMemoryCache(ttlMs?, maxEntries?)`
- `scoreRisk(...)`, `DEFAULT_THRESHOLDS`

Options: `providers`, `timeoutMs` (8000, for all attempts of one provider together), `retries` (0), `retryDelayMs` (200, doubles each time), `minOrders` (3), `thresholds`, `combine` (`"sum"` or `"largest"`), `cache`.

## Responsible use

A low success rate is a signal, not proof. Use it to ask for advance payment or confirm by phone,
not to silently reject customers. Store phone numbers only as long as you need them and follow applicable privacy law.

## Contributing

Issues and pull requests are welcome, especially example providers for official courier APIs. See [CONTRIBUTING.md](CONTRIBUTING.md).

## FAQ

**How do I check a customer's delivery success rate in Bangladesh?**
Install `@0xzahed/courier-risk`, add your courier providers, and call `checkPhone('01XXXXXXXXX', { providers })`. It returns a risk level and the success ratio.

**How do I reduce fake or returned COD orders?**
Check the phone number's history before confirming the order and flag medium or high risk results for a call or advance payment.

**Does it work with Steadfast, Pathao and RedX?**
It is provider-agnostic. You connect the courier APIs you have access to through `httpProvider` or `customProvider`. The package does not scrape or bundle credentials.

**What if a customer has very few orders?**
Below `minOrders` (default 3) the result is `unknown` rather than a guess.

## License

MIT
