import { DEFAULT_THRESHOLDS, scoreRisk } from "./score.js";
import { normalizePhone } from "./phone.js";
import { PermanentError, validateCounts } from "./providers.js";
import type { CheckOptions, CheckResult, Counts, Provider, ProviderResult, Thresholds } from "./types.js";

const message = (e: unknown) => (e instanceof Error ? e.message : String(e));

async function lookupWithRetry(p: Provider, phone: string, signal: AbortSignal, retries: number, delayMs: number): Promise<Required<Counts>> {
  for (let attempt = 0; ; attempt++) {
    try {
      return validateCounts(await p.lookup(phone, { signal }), p.name);
    } catch (e) {
      if (attempt >= retries || signal.aborted || e instanceof PermanentError) throw e;
      await new Promise((resolve) => setTimeout(resolve, delayMs * 2 ** attempt));
      if (signal.aborted) throw e;
    }
  }
}

async function runProvider(p: Provider, phone: string, opts: CheckOptions): Promise<ProviderResult> {
  const timeoutMs = opts.timeoutMs ?? 8000;
  const ctrl = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const counts = await Promise.race([
      lookupWithRetry(p, phone, ctrl.signal, opts.retries ?? 0, opts.retryDelayMs ?? 200),
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => {
          // reject first: aborting makes the provider's own request fail too, and "timed out" is the useful message
          reject(new Error(`${p.name}: timed out after ${timeoutMs}ms`));
          ctrl.abort();
        }, timeoutMs);
      }),
    ]);
    const finished = counts.total - counts.pending;
    return { name: p.name, ok: true, ...counts, successRate: finished > 0 ? counts.delivered / finished : null };
  } catch (e) {
    return { name: p.name, ok: false, total: 0, delivered: 0, cancelled: 0, pending: 0, successRate: null, error: message(e) };
  } finally {
    clearTimeout(timer);
  }
}

/** Adds up the providers and scores them with the thresholds of this call. */
function summarize(phone: string, providers: ProviderResult[], opts: CheckOptions): CheckResult {
  const answered = providers.filter((p) => p.ok);
  const failed = providers.filter((p) => !p.ok);
  const withOrders = answered.filter((p) => p.total > 0);
  // on a tie the first provider in the list wins
  const largest = withOrders.reduce<ProviderResult | undefined>((best, p) => (best && best.total >= p.total ? best : p), undefined);
  const counted = opts.combine === "largest" ? (largest ? [largest] : []) : answered;
  const sum = (key: "total" | "delivered" | "cancelled" | "pending") => counted.reduce((s, p) => s + (p[key] ?? 0), 0);
  const total = sum("total");
  const delivered = sum("delivered");
  const pending = sum("pending");
  const thresholds: Thresholds = {
    low: opts.thresholds?.low ?? DEFAULT_THRESHOLDS.low,
    medium: opts.thresholds?.medium ?? DEFAULT_THRESHOLDS.medium,
  };
  const scored = scoreRisk(total - pending, delivered, opts.minOrders ?? 3, thresholds);
  const reasons = answered.length ? [...scored.reasons] : ["The order history could not be loaded, so this number was not checked."];
  if (opts.combine === "largest" && withOrders.length > 1) reasons.push(`Only the orders from ${largest!.name} were counted, because the providers may overlap.`);
  if (pending) reasons.push(`${pending} order(s) still on the way were not counted.`);
  if (failed.length) reasons.push(`${failed.length} of ${providers.length} provider(s) failed: ${failed.map((f) => f.name).join(", ")}.`);
  return { phone, providers, total, delivered, cancelled: sum("cancelled"), pending, successRate: scored.successRate, risk: scored.risk, reasons };
}

/** Checks one phone number across all providers. Provider and cache failures never throw; provider failures are reported per provider. */
export async function checkPhone(phoneInput: string, opts: CheckOptions): Promise<CheckResult> {
  const phone = normalizePhone(phoneInput);
  if (!phone) throw new TypeError(`Invalid Bangladeshi mobile number: ${JSON.stringify(phoneInput)}`);
  if (!opts.providers?.length) throw new TypeError("At least one provider is required");
  if (opts.combine !== undefined && opts.combine !== "sum" && opts.combine !== "largest") throw new TypeError('combine must be "sum" or "largest"');

  // The history depends on the providers, so they are part of the key. The score does not: it is worked out again
  // on every call, so different thresholds or minOrders can share one cache.
  const key = JSON.stringify([phone, ...opts.providers.map((p) => p.name).sort()]);
  if (opts.cache) {
    try {
      const cached = await opts.cache.get(key);
      if (cached) return summarize(phone, cached.providers, opts);
    } catch {
      /* a broken cache must not stop the check */
    }
  }

  const providers = await Promise.all(opts.providers.map((p) => runProvider(p, phone, opts)));
  const result = summarize(phone, providers, opts);
  // do not cache results where any provider failed; they may be incomplete
  if (opts.cache && providers.every((p) => p.ok)) {
    try {
      await opts.cache.set(key, result);
    } catch {
      /* the result is still valid without the cache */
    }
  }
  return result;
}

/**
 * Checks many numbers with limited concurrency. Invalid numbers are returned as errors, not thrown.
 * A number that appears more than once, in any format, is looked up once.
 */
export async function checkMany(
  phones: string[],
  opts: CheckOptions,
  concurrency = 5,
): Promise<Array<{ input: string; result?: CheckResult; error?: string }>> {
  const out: Array<{ input: string; result?: CheckResult; error?: string }> = new Array(phones.length);
  const groups = new Map<string, number[]>();
  phones.forEach((input, i) => {
    const key = normalizePhone(input) ?? `invalid:${i}`;
    groups.set(key, [...(groups.get(key) ?? []), i]);
  });
  const queue = [...groups.values()];
  let next = 0;
  const worker = async () => {
    while (next < queue.length) {
      const indexes = queue[next++] as number[];
      let outcome: { result?: CheckResult; error?: string };
      try {
        outcome = { result: await checkPhone(phones[indexes[0] as number] as string, opts) };
      } catch (e) {
        outcome = { error: message(e) };
      }
      for (const i of indexes) out[i] = { input: phones[i] as string, ...outcome };
    }
  };
  await Promise.all(Array.from({ length: Math.max(1, Math.min(concurrency, queue.length)) }, worker));
  return out;
}
