export interface Counts {
  total: number;
  delivered: number;
  cancelled: number;
  /** Orders still on the way. They are part of `total` but are left out of the success rate. Default 0. */
  pending?: number;
}

export interface LookupContext {
  signal: AbortSignal;
}

/** A source of delivery history for a phone number (a courier API, your own DB, ...). */
export interface Provider {
  name: string;
  lookup(phone: string, ctx: LookupContext): Promise<Counts>;
}

export interface ProviderResult {
  name: string;
  ok: boolean;
  total: number;
  delivered: number;
  cancelled: number;
  pending: number;
  successRate: number | null;
  error?: string;
}

export type RiskLevel = "low" | "medium" | "high" | "unknown";

export interface Thresholds {
  /** success rate at or above this is "low" risk (default 0.85) */
  low: number;
  /** success rate at or above this is "medium" risk, below is "high" (default 0.6) */
  medium: number;
}

/**
 * Where results are kept between checks. Methods may be synchronous or return a promise, so Redis and similar stores work.
 * A cache that throws or rejects never breaks a check. Treat the key as opaque: it contains the phone number and the provider names.
 */
export interface Cache {
  get(key: string): CheckResult | null | undefined | Promise<CheckResult | null | undefined>;
  set(key: string, value: CheckResult): unknown;
}

/** The synchronous cache returned by `createMemoryCache()`. */
export interface MemoryCache extends Cache {
  get(key: string): CheckResult | undefined;
  set(key: string, value: CheckResult): void;
}

export interface CheckOptions {
  providers: Provider[];
  /** per-provider timeout in ms, including retries (default 8000) */
  timeoutMs?: number;
  /** extra attempts when a provider fails with a network error, HTTP 408, 429 or 5xx, or a thrown error (default 0) */
  retries?: number;
  /** wait before the first retry in ms, doubled for each further retry (default 200) */
  retryDelayMs?: number;
  /** fewer finished orders than this gives risk "unknown" (default 3) */
  minOrders?: number;
  thresholds?: Partial<Thresholds>;
  /**
   * How the counts of several providers are combined.
   * "sum" (default) adds them up. Use it when no order can appear in two providers.
   * "largest" uses only the provider with the most orders. Use it when providers overlap, for example your own database
   * and the courier that delivered the same orders.
   */
  combine?: "sum" | "largest";
  cache?: Cache;
}

export interface CheckResult {
  phone: string;
  providers: ProviderResult[];
  total: number;
  delivered: number;
  cancelled: number;
  pending: number;
  successRate: number | null;
  risk: RiskLevel;
  reasons: string[];
}
