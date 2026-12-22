/**
 * The numbers the strategies need and the repository never defined.
 *
 * The desk describes each strategy in a sentence — "enters with the prevailing
 * move after a shallow retracement" — and no file says how deep shallow is.
 * Those numbers decide when paper money is put at risk, so they are the
 * operator's to choose. Master 04G §2: *"identify it explicitly and provide a
 * proposed specification for review rather than silently inventing it."*
 *
 * So the proposal and the approval are separate values:
 *
 *  - `PROPOSED_PARAMETERS` is the 04G proposal, kept for comparison.
 *  - `APPROVED_PAPER_PARAMETERS` is what the operator approved in Master
 *    04G.1, **for paper-trading evaluation only**. It is written out in full
 *    rather than derived, so editing the proposal cannot move the approval.
 *  - `ACTIVE_PARAMETERS` is what the desk runs. Were it `null`, the built-in
 *    strategies would refuse every entry with `parameters-not-approved`.
 *
 * A changed value is a new specification: give it a new `version` and have it
 * approved. The approval is not for live trading, and nothing about these
 * values implies a return. What they did on historical data is in
 * `docs/MASTER-04G.1-PAPER-PARAMETERS-AND-HISTORICAL-VALIDATION-REPORT.md`.
 */

import type { Timeframe } from "../types";

/**
 * A threshold that moves with `entrySensitivity`.
 *
 * The desk defines 1 as "very selective" and 10 as "very permissive" and
 * nothing between, so the steps are linear.
 */
export interface Graded {
  selective: number;
  permissive: number;
}

export interface StrategyParameters {
  /** Recorded with every decision, so a journal line names its rules. */
  version: string;
  /** Bars in the average true range that distances are measured in. */
  atrBars: number;
  trend: {
    /** Bars of the trading timeframe in one higher-timeframe bar. */
    factor: Readonly<Record<Timeframe, number>>;
    /** Higher-timeframe bars in the average the trend is read from. */
    averageBars: number;
  };
  volatility: {
    /** Bars in the average that recent range is compared with. */
    baselineBars: number;
    /** Normal bounds for recent range over baseline range. */
    min: number;
    max: number;
  };
  momentumPullback: {
    /** Bars searched for the trend leg. */
    lookbackBars: number;
    /** Smallest leg that counts as clear, in ATRs. */
    minLegAtr: Graded;
    /** Share of the leg given back before it counts as a pullback. */
    minRetrace: number;
    /** Share given back beyond which it is no longer shallow. */
    maxRetrace: Graded;
  };
  meanReversion: {
    averageBars: number;
    /** Distance from the average, in standard deviations, that is stretched. */
    minDeviations: Graded;
  };
  breakout: {
    /** Bars whose high and low define the range. */
    rangeBars: number;
    /** True range of the breaking bar, in ATRs, that counts as expansion. */
    minExpansion: Graded;
    /** Bars after a break in which a retest still counts. */
    retestBars: number;
    /** How close to the level a retest must come, in ATRs. */
    retestAtr: number;
  };
}

export const PROPOSED_PARAMETERS: StrategyParameters = {
  version: "proposed-1",
  atrBars: 14,
  trend: { factor: { "1m": 5, "5m": 3, "15m": 4 }, averageBars: 20 },
  volatility: { baselineBars: 50, min: 0.5, max: 2 },
  momentumPullback: {
    lookbackBars: 20,
    minLegAtr: { selective: 4, permissive: 2 },
    minRetrace: 0.2,
    maxRetrace: { selective: 0.382, permissive: 0.618 },
  },
  meanReversion: { averageBars: 20, minDeviations: { selective: 2.5, permissive: 1.5 } },
  breakout: {
    rangeBars: 20,
    minExpansion: { selective: 2, permissive: 1.2 },
    retestBars: 5,
    retestAtr: 0.25,
  },
};

/** Approved by the operator for paper evaluation. (Master 04G.1 §3.) */
export const APPROVED_PAPER_PARAMETERS: StrategyParameters = {
  version: "approved-paper-1",
  atrBars: 14,
  trend: { factor: { "1m": 5, "5m": 3, "15m": 4 }, averageBars: 20 },
  volatility: { baselineBars: 50, min: 0.5, max: 2 },
  momentumPullback: {
    lookbackBars: 20,
    minLegAtr: { selective: 4, permissive: 2 },
    minRetrace: 0.2,
    maxRetrace: { selective: 0.382, permissive: 0.618 },
  },
  meanReversion: { averageBars: 20, minDeviations: { selective: 2.5, permissive: 1.5 } },
  breakout: {
    rangeBars: 20,
    minExpansion: { selective: 2, permissive: 1.2 },
    retestBars: 5,
    retestAtr: 0.25,
  },
};

/** What the desk runs. Simulated entries only: no path here reaches a broker. */
export const ACTIVE_PARAMETERS: StrategyParameters | null = APPROVED_PAPER_PARAMETERS;

/** A graded threshold at this sensitivity, 1 to 10. */
export function graded(g: Graded, sensitivity: number): number {
  return g.selective + ((g.permissive - g.selective) * (sensitivity - 1)) / 9;
}
