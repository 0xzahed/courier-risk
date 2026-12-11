import type { RiskLevel, Thresholds } from "./types.js";

export const DEFAULT_THRESHOLDS: Thresholds = { low: 0.85, medium: 0.6 };

export function scoreRisk(
  total: number,
  delivered: number,
  minOrders: number,
  thresholds: Thresholds,
): { successRate: number | null; risk: RiskLevel; reasons: string[] } {
  if (total <= 0) {
    return { successRate: null, risk: "unknown", reasons: ["No order history found for this number."] };
  }
  const successRate = delivered / total;
  const pct = Math.round(successRate * 100);
  if (total < minOrders) {
    return { successRate, risk: "unknown", reasons: [`Only ${total} past order(s); need at least ${minOrders} for a reliable score.`] };
  }
  if (successRate >= thresholds.low) return { successRate, risk: "low", reasons: [`${pct}% of ${total} orders were delivered.`] };
  if (successRate >= thresholds.medium) return { successRate, risk: "medium", reasons: [`${pct}% of ${total} orders were delivered; consider advance payment.`] };
  return { successRate, risk: "high", reasons: [`Only ${pct}% of ${total} orders were delivered; ask for advance payment or confirm by call.`] };
}
