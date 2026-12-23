/**
 * The numbers the shared entry filters need.
 *
 * They decide when paper money is put at risk, so they are the operator's to
 * choose. `APPROVED_PAPER_PARAMETERS` holds what was approved in Master 04G.1
 * **for paper-trading evaluation only**. The thresholds of the three retired
 * strategies were part of that approval and went with their code; the values
 * left here are unchanged.
 *
 * A changed value is a new specification: give it a new `version` and have it
 * approved. The approval is not for live trading, and nothing here implies a
 * return.
 */

import type { Timeframe } from "../types";

export interface StrategyParameters {
  /** Recorded with every decision, so a journal line names its numbers. */
  version: string;
  /** Bars in the average true range. */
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
}

/** Approved by the operator for paper evaluation. (Master 04G.1 §3.) */
export const APPROVED_PAPER_PARAMETERS: StrategyParameters = {
  version: "approved-paper-1",
  atrBars: 14,
  trend: { factor: { "1m": 5, "5m": 3, "15m": 4 }, averageBars: 20 },
  volatility: { baselineBars: 50, min: 0.5, max: 2 },
};

/** What the desk runs. Null would refuse every built-in entry with `parameters-not-approved`. */
export const ACTIVE_PARAMETERS: StrategyParameters | null = APPROVED_PAPER_PARAMETERS;
