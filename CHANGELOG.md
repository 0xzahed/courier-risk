# Changelog

## 1.2.0 - 2026-12-26

Fixed

- When every provider fails, the reason is "The order history could not be loaded, so this number was not checked." It said "No order history found for this number", as if the customer were new.

Added

- `combine: "largest"` for providers that can hold the same orders. The default is still to add them up, which counts such an order twice.

## 1.1.0 - 2026-12-23

Fixed

- A shared cache no longer returns a result that was scored with other thresholds, or that came from other providers. The history is cached per number and provider set, and it is scored again on every call.
- Counts where delivered, cancelled and pending add up to more than the total are now rejected as invalid. Before, 8 delivered and 8 cancelled out of 10 was accepted.
- `thresholds: { low: undefined }` now keeps the default instead of giving a wrong risk level.
- TypeScript projects that compile to CommonJS with `module: node16` can import the package (error TS1479).
- Refreshing an entry in a full memory cache no longer removes another entry.
- A timed out request is always reported as "timed out", not as an abort error.

Added

- `pending` in the counts: orders still on the way are left out of the success rate.
- `retries` and `retryDelayMs` for network errors, HTTP 408, 429 and 5xx. Off by default.
- The cache can be asynchronous, for example Redis. A cache that fails never breaks a check.
- `headers` of `httpProvider` can be a function, for tokens that expire.
- `checkMany` looks up a repeated number once.
- Numbers that start with `00880` are accepted.

If you wrote your own cache: the key is no longer the plain phone number. Treat it as an opaque string.

## 1.0.2 - 2026-12-12

- Better npm discoverability: clearer description, more accurate keywords, README FAQ, and an `llms.txt` summary for AI assistants. No code changes.

## 1.0.1

- Add repository, homepage and bug tracker links to the package metadata. No code changes.

## 1.0.0

- First release: phone normalization, provider aggregation, risk scoring, cache, batch checks.
