export interface Counts {
  total: number;
  delivered: number;
  cancelled: number;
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

export interface Cache {
  get(key: string): CheckResult | undefined;
  set(key: string, value: CheckResult): void;
}

export interface CheckOptions {
  providers: Provider[];
  /** per-provider timeout in ms (default 8000) */
  timeoutMs?: number;
  /** fewer orders than this gives risk "unknown" (default 3) */
  minOrders?: number;
  thresholds?: Partial<Thresholds>;
  cache?: Cache;
}

export interface CheckResult {
  phone: string;
  providers: ProviderResult[];
  total: number;
  delivered: number;
  cancelled: number;
  successRate: number | null;
  risk: RiskLevel;
  reasons: string[];
}
