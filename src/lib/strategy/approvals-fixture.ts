import type { StrategyApprovals } from "./approvals";

/**
 * Test only: the approvals as they stood before Master 05.1, for suites about
 * other controls, which need an entry to get as far as the control they test.
 * `retirement.test.ts` runs on the real policy, and checks nothing in the app
 * imports this file.
 */
export const STRATEGY_APPROVALS: StrategyApprovals = {
  approved: ["momentum-pullback", "mean-reversion", "breakout"],
  retired: [],
};
