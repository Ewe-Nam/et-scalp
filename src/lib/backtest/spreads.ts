/**
 * How wide the market was, by trading session.
 *
 * Each value is the ask minus the bid at one bar's open, in the desk's points
 * and by the same conversion the desk's limit uses. A minute with no price has
 * no bar and is not counted. Bars are weighted alike, so this describes time in
 * the market, not volume.
 */

import { pointSize, spreadPoints } from "../sim/execution";
import { sessionOpen } from "../strategy/sessions";
import type { Dataset, Period } from "./dataset";

export const SPREAD_SESSIONS = ["Tokyo", "London", "New York", "London/New York overlap"] as const;
export type SpreadSession = (typeof SPREAD_SESSIONS)[number];

/** Every heading a moment falls under. The overlap is in all three of its own. */
export function spreadSessions(at: number): SpreadSession[] {
  const london = sessionOpen("London", at);
  const newYork = sessionOpen("New York", at);
  const out: SpreadSession[] = [];
  if (sessionOpen("Tokyo", at)) out.push("Tokyo");
  if (london) out.push("London");
  if (newYork) out.push("New York");
  if (london && newYork) out.push("London/New York overlap");
  return out;
}

export interface SpreadStats {
  samples: number;
  median: number;
  mean: number;
  p75: number;
  p90: number;
  p95: number;
  min: number;
  max: number;
  /** Share of samples strictly above the limit, 0 to 1. */
  aboveLimit: number;
}

/** Percentiles are nearest-rank: the smallest value with at least that share at or below it. */
export function spreadStats(points: readonly number[], limit: number): SpreadStats | null {
  const n = points.length;
  if (n === 0) return null;
  const s = Float64Array.from(points).sort();
  const rank = (q: number) => s[Math.max(0, Math.ceil(q * n) - 1)];
  let sum = 0;
  let above = 0;
  for (const x of s) {
    sum += x;
    if (x > limit) above += 1;
  }
  return {
    samples: n, median: rank(0.5), mean: sum / n, p75: rank(0.75), p90: rank(0.9), p95: rank(0.95),
    min: s[0], max: s[n - 1], aboveLimit: above / n,
  };
}

/** Spreads at each bar's open, sorted into sessions. Refuses a file without both sides. */
export function spreadsBySession(d: Dataset, period: Period): Record<SpreadSession, number[]> {
  if (!d.bid || !d.ask) throw new Error("The data has no bid and ask, so its spread was not measured.");
  if (!(pointSize(d.symbol) > 0)) throw new Error("The symbol has no point size.");
  const out = Object.fromEntries(SPREAD_SESSIONS.map((s) => [s, [] as number[]])) as Record<
    SpreadSession,
    number[]
  >;
  for (let i = 0; i < d.length; i += 1) {
    if (d.time[i] < period.from || d.time[i] >= period.to) continue;
    const sessions = spreadSessions(d.time[i]);
    if (sessions.length === 0) continue;
    const points = spreadPoints(d.symbol, d.bid[0][i], d.ask[0][i]);
    for (const s of sessions) out[s].push(points);
  }
  return out;
}
