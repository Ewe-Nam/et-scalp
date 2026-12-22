/**
 * Which strategy types may open an automated position. (Master 05.1.)
 *
 * This is the whole policy, and it is source code on purpose: the desk reads it
 * from here and from nowhere else. No command, stored field, browser payload or
 * engine message can change it, so approving a strategy is a reviewed commit.
 *
 * Nothing is approved. Being absent from `approved` is a refusal, whatever a
 * strategy is called, and `retired` wins if a type is ever in both.
 */
export interface StrategyApprovals {
  readonly approved: readonly string[];
  /** Tried and rejected on the evidence in the Master 05 report. */
  readonly retired: readonly string[];
}

export const STRATEGY_APPROVALS: StrategyApprovals = {
  approved: [],
  retired: ["momentum-pullback", "mean-reversion", "breakout"],
};
