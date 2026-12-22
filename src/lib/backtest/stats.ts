/**
 * What a list of historical trades adds up to.
 *
 * A trade is one setup: every order opened together, through every partial
 * close. Counting partials separately would turn one winner into three.
 */

import type { Candle } from "../types";
import type { Trade } from "./replay";
import { sessionOpen } from "../strategy/sessions";

/** Below this many trades a result is reported and marked insufficient. */
export const MIN_SAMPLE = 100;

export interface Stats {
  trades: number;
  sufficient: boolean;
  /** Result above zero, below zero, and exactly zero. */
  wins: number;
  losses: number;
  flat: number;
  /** wins / trades. Null with no trades, as is everything below it. */
  winRate: number | null;
  /** Sum of winning results, and of losing ones as a positive number. */
  grossProfit: number;
  grossLoss: number;
  net: number;
  /** grossProfit / grossLoss. Null without a loss to divide by. */
  profitFactor: number | null;
  /** Mean result per trade, in account currency. */
  expectancy: number | null;
  /** Mean result as a multiple of the money the initial stop put at risk. */
  expectancyR: number | null;
  /**
   * 95% interval for `expectancyR`, normal approximation. Trades are treated
   * as independent, which flatters its width.
   */
  rInterval: [number, number] | null;
  averageWin: number | null;
  averageLoss: number | null;
  /** Largest fall from a peak of the running total, in order of closing. */
  maxDrawdown: number;
  maxConsecutiveLosses: number;
  averageHoldMinutes: number | null;
  tradesPerDay: number | null;
  averageSpreadPips: number | null;
}

/** `days`: trading days covered, for the rate. */
export function stats(trades: readonly Trade[], days: number): Stats {
  const n = trades.length;
  const sum = (f: (t: Trade) => number) => trades.reduce((s, t) => s + f(t), 0);
  const mean = (f: (t: Trade) => number) => (n ? sum(f) / n : null);
  const wins = trades.filter((t) => t.pnl > 0);
  const losses = trades.filter((t) => t.pnl < 0);
  const grossProfit = wins.reduce((s, t) => s + t.pnl, 0);
  const grossLoss = -losses.reduce((s, t) => s + t.pnl, 0);

  let total = 0;
  let peak = 0;
  let maxDrawdown = 0;
  let run = 0;
  let maxConsecutiveLosses = 0;
  const ordered = [...trades].sort((a, b) => a.closedAt - b.closedAt || a.openedAt - b.openedAt);
  for (const t of ordered) {
    total += t.pnl;
    peak = Math.max(peak, total);
    maxDrawdown = Math.max(maxDrawdown, peak - total);
    run = t.pnl < 0 ? run + 1 : 0;
    maxConsecutiveLosses = Math.max(maxConsecutiveLosses, run);
  }

  const expectancyR = mean((t) => t.r);
  let rInterval: Stats["rInterval"] = null;
  if (n > 1 && expectancyR !== null) {
    const variance = sum((t) => (t.r - expectancyR) ** 2) / (n - 1);
    const half = 1.96 * Math.sqrt(variance / n);
    rInterval = [expectancyR - half, expectancyR + half];
  }

  return {
    trades: n,
    sufficient: n >= MIN_SAMPLE,
    wins: wins.length,
    losses: losses.length,
    flat: n - wins.length - losses.length,
    winRate: n ? wins.length / n : null,
    grossProfit,
    grossLoss,
    net: grossProfit - grossLoss,
    profitFactor: grossLoss > 0 ? grossProfit / grossLoss : null,
    expectancy: mean((t) => t.pnl),
    expectancyR,
    rInterval,
    averageWin: wins.length ? grossProfit / wins.length : null,
    averageLoss: losses.length ? -grossLoss / losses.length : null,
    maxDrawdown,
    maxConsecutiveLosses,
    averageHoldMinutes: mean((t) => (t.closedAt - t.openedAt) / 60_000),
    tradesPerDay: days > 0 ? n / days : null,
    averageSpreadPips: mean((t) => t.spreadPips),
  };
}

/* ----------------------------------------------------------------- regimes */

export type SessionBucket = "London only" | "London/New York overlap" | "New York only" | "Neither";

export function sessionBucket(at: number): SessionBucket {
  const london = sessionOpen("London", at);
  const newYork = sessionOpen("New York", at);
  if (london && newYork) return "London/New York overlap";
  return london ? "London only" : newYork ? "New York only" : "Neither";
}

/** Bars read for a regime: five hours of 5-minute bars. */
export const REGIME_BARS = 60;

/**
 * Two readings of the bars before an entry, for grouping results afterwards.
 * They are descriptive. No entry decision uses them.
 *
 *  - `range`: mean bar range as a share of price.
 *  - `efficiency`: net move over total movement, 0 (ranging) to 1 (one way).
 */
export function regimeOf(bars: readonly Candle[]): { range: number; efficiency: number } | null {
  if (bars.length < REGIME_BARS) return null;
  const last = bars.slice(-REGIME_BARS);
  const range = last.reduce((s, b) => s + (b.high - b.low) / b.close, 0) / last.length;
  let path = 0;
  for (let i = 1; i < last.length; i += 1) path += Math.abs(last[i].close - last[i - 1].close);
  const net = Math.abs(last[last.length - 1].close - last[0].close);
  return { range, efficiency: path > 0 ? net / path : 0 };
}

/** The value at quantile `q` of a sample. */
export function quantile(xs: readonly number[], q: number): number {
  if (xs.length === 0) throw new Error("No values.");
  const s = [...xs].sort((a, b) => a - b);
  return s[Math.min(s.length - 1, Math.floor(q * s.length))];
}
