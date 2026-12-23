import type { SimulatedPosition, StrategyProfile } from "../types";
import { STRATEGY_APPROVALS } from "./approvals";

/** Why a strategy type may not open a position. Retirement covers entries only. */
export type StrategyRefusal = "strategy-retired" | "strategy-not-approved";

/** May this strategy type open an automated position? Null means yes. No caller can supply its own list. */
export function strategyRefusal(kind: unknown): StrategyRefusal | null {
  if (typeof kind !== "string") return "strategy-not-approved";
  if (STRATEGY_APPROVALS.retired.includes(kind)) return "strategy-retired";
  return STRATEGY_APPROVALS.approved.includes(kind) ? null : "strategy-not-approved";
}

/**
 * May this resting order still fill?
 *
 * Judged on the rules the desk stamped on it when it was made. An order with no
 * stamp cannot be tied to a strategy: whatever its strategy is set to today is
 * not evidence of what made it, so that only chooses which refusal to give.
 */
export function pendingRefusal(
  p: SimulatedPosition,
  strategies: readonly StrategyProfile[],
): StrategyRefusal | null {
  if (p.rules) return strategyRefusal(p.rules.kind);
  const now = strategies.find((s) => s.id === p.strategyId)?.kind;
  return strategyRefusal(now) ?? "strategy-not-approved";
}
