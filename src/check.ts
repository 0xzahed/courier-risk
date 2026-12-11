import { DEFAULT_THRESHOLDS, scoreRisk } from "./score.js";
import { normalizePhone } from "./phone.js";
import { validateCounts } from "./providers.js";
import type { CheckOptions, CheckResult, Provider, ProviderResult } from "./types.js";

async function runProvider(p: Provider, phone: string, timeoutMs: number): Promise<ProviderResult> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const counts = validateCounts(
      await Promise.race([
        p.lookup(phone, { signal: ctrl.signal }),
        new Promise<never>((_, rej) => ctrl.signal.addEventListener("abort", () => rej(new Error(`${p.name}: timed out after ${timeoutMs}ms`)))),
      ]),
      p.name,
    );
    return { name: p.name, ok: true, ...counts, successRate: counts.total > 0 ? counts.delivered / counts.total : null };
  } catch (e) {
    return { name: p.name, ok: false, total: 0, delivered: 0, cancelled: 0, successRate: null, error: e instanceof Error ? e.message : String(e) };
  } finally {
    clearTimeout(timer);
  }
}

/** Checks one phone number across all providers. Provider failures never throw; they are reported per provider. */
export async function checkPhone(phoneInput: string, opts: CheckOptions): Promise<CheckResult> {
  const phone = normalizePhone(phoneInput);
  if (!phone) throw new TypeError(`Invalid Bangladeshi mobile number: ${JSON.stringify(phoneInput)}`);
  if (!opts.providers?.length) throw new TypeError("At least one provider is required");

  const cached = opts.cache?.get(phone);
  if (cached) return cached;

  const providers = await Promise.all(opts.providers.map((p) => runProvider(p, phone, opts.timeoutMs ?? 8000)));
  const okOnes = providers.filter((p) => p.ok);
  const total = okOnes.reduce((s, p) => s + p.total, 0);
  const delivered = okOnes.reduce((s, p) => s + p.delivered, 0);
  const cancelled = okOnes.reduce((s, p) => s + p.cancelled, 0);
  const scored = scoreRisk(total, delivered, opts.minOrders ?? 3, { ...DEFAULT_THRESHOLDS, ...opts.thresholds });

  const reasons = [...scored.reasons];
  const failed = providers.filter((p) => !p.ok);
  if (failed.length) reasons.push(`${failed.length} of ${providers.length} provider(s) failed: ${failed.map((f) => f.name).join(", ")}.`);

  const result: CheckResult = { phone, providers, total, delivered, cancelled, successRate: scored.successRate, risk: scored.risk, reasons };
  // do not cache results where any provider failed; they may be incomplete
  if (!failed.length) opts.cache?.set(phone, result);
  return result;
}

/** Checks many numbers with limited concurrency. Invalid numbers are returned as errors, not thrown. */
export async function checkMany(
  phones: string[],
  opts: CheckOptions,
  concurrency = 5,
): Promise<Array<{ input: string; result?: CheckResult; error?: string }>> {
  const out: Array<{ input: string; result?: CheckResult; error?: string }> = new Array(phones.length);
  let next = 0;
  const worker = async () => {
    while (next < phones.length) {
      const i = next++;
      const input = phones[i] as string;
      try {
        out[i] = { input, result: await checkPhone(input, opts) };
      } catch (e) {
        out[i] = { input, error: e instanceof Error ? e.message : String(e) };
      }
    }
  };
  await Promise.all(Array.from({ length: Math.max(1, Math.min(concurrency, phones.length)) }, worker));
  return out;
}
