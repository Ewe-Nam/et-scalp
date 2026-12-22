/**
 * The three entry rules.
 *
 * Pure functions of completed bars, a configuration and a parameter set. No
 * clock, no randomness, no account, no storage: the same inputs give the same
 * answer, and there is nothing here through which one account could affect
 * another. A match is a *request* for an entry. The desk's own admission and
 * risk gates still decide whether one opens.
 *
 * Shorts are the longs' rules on the mirrored series (every price negated, so
 * highs become lows). One set of conditions cannot drift out of step with a
 * hand-written opposite.
 *
 * No claim is made that any of these rules is profitable.
 */

import type { Candle, StrategyKind, StrategyProfile, Timeframe } from "../types";
import { aggregate, TIMEFRAME_MS } from "./market-data";
import { graded, type StrategyParameters } from "./parameters";
import { sideAllowed } from "./sessions";

export type Side = "long" | "short";

export type RuleRefusal =
  | "config-incomplete"
  | "no-setup"
  /** Both sides matched, so the bars do not say which way to trade. */
  | "ambiguous-setup"
  | "direction-not-allowed"
  | "trend-filter"
  | "volatility-filter";

/** Measured values and condition results, flat so the journal can hold them. */
export type Conditions = Record<string, number | boolean | string | null>;

export interface Assessment {
  side: Side | null;
  reason: RuleRefusal | null;
  conditions: Conditions;
}

export type RuleConfig = Pick<
  StrategyProfile,
  "kind" | "direction" | "timeframe" | "trendFilter" | "volatilityFilter" | "entrySensitivity"
>;

/* ------------------------------------------------------------- indicators */

const mean = (xs: readonly number[]): number => xs.reduce((a, b) => a + b, 0) / xs.length;
const highest = (bars: readonly Candle[]): number => Math.max(...bars.map((b) => b.high));
const lowest = (bars: readonly Candle[]): number => Math.min(...bars.map((b) => b.low));

/** True range of bar `i`, which needs the bar before it. */
function trueRange(bars: readonly Candle[], i: number): number {
  const prev = bars[i - 1].close;
  return Math.max(bars[i].high, prev) - Math.min(bars[i].low, prev);
}

/** Mean true range of the `n` bars ending at `end`, inclusive. */
export function atr(bars: readonly Candle[], n: number, end = bars.length - 1): number {
  const ranges: number[] = [];
  for (let i = end - n + 1; i <= end; i += 1) ranges.push(trueRange(bars, i));
  return mean(ranges);
}

/** -1, 0 or 1: which way the higher timeframe is going. */
export function trendOf(
  bars: readonly Candle[],
  timeframe: Timeframe,
  p: StrategyParameters,
): -1 | 0 | 1 {
  const n = p.trend.averageBars;
  const closes = aggregate(bars, TIMEFRAME_MS[timeframe], p.trend.factor[timeframe]).map(
    (b) => b.close,
  );
  if (closes.length < n + 1) return 0;
  const now = mean(closes.slice(-n));
  const before = mean(closes.slice(-n - 1, -1));
  const last = closes[closes.length - 1];
  // Price on one side of its average *and* the average moving that way.
  if (last > now && now > before) return 1;
  if (last < now && now < before) return -1;
  return 0;
}

const mirror = (bars: readonly Candle[]): Candle[] =>
  bars.map((b) => ({ ...b, open: -b.open, high: -b.low, low: -b.high, close: -b.close }));

/* ------------------------------------------------------------ entry rules */

interface Setup {
  match: boolean;
  conditions: Conditions;
}

type Rule = (bars: readonly Candle[], p: StrategyParameters, sensitivity: number) => Setup;

/**
 * "Enters with the prevailing move after a shallow retracement. Needs a clear
 * trend leg, then a pullback that holds above the prior structure."
 */
const momentumPullback: Rule = (bars, p, sensitivity) => {
  const q = p.momentumPullback;
  const last = bars[bars.length - 1];
  const before = bars[bars.length - 2];
  const window = bars.slice(-q.lookbackBars - 1, -1);

  // The leg: up to the window's highest bar, from the lowest point before it.
  const top = highest(window);
  const topAt = window.findIndex((b) => b.high === top);
  const base = lowest(window.slice(0, topAt + 1));
  const leg = top - base;
  const range = atr(bars, p.atrBars);
  const legAtr = range > 0 ? leg / range : 0;

  // The pullback: the lowest point since, including the signal bar.
  const pullback = lowest([...window.slice(topAt + 1), last]);
  const retrace = leg > 0 ? (top - pullback) / leg : 0;

  const clearLeg = legAtr >= graded(q.minLegAtr, sensitivity);
  const pulledBack = topAt < window.length - 1 && retrace >= q.minRetrace;
  const shallow = retrace <= graded(q.maxRetrace, sensitivity);
  const holdsStructure = pullback > base;
  const resumed = last.close > last.open && last.close > before.high;

  return {
    match: clearLeg && pulledBack && shallow && holdsStructure && resumed,
    conditions: { legAtr, retrace, clearLeg, pulledBack, shallow, holdsStructure, resumed },
  };
};

/** "Fades stretched moves back toward a short-term average." */
const meanReversion: Rule = (bars, p, sensitivity) => {
  const q = p.meanReversion;
  const closes = bars.slice(-q.averageBars).map((b) => b.close);
  const average = mean(closes);
  const deviation = Math.sqrt(mean(closes.map((c) => (c - average) ** 2)));
  const last = closes[closes.length - 1];
  // Measured downward: a long fades a move below the average.
  const deviationsBelow = deviation > 0 ? (average - last) / deviation : 0;
  const stretched = deviationsBelow >= graded(q.minDeviations, sensitivity);
  return { match: stretched, conditions: { deviationsBelow, stretched } };
};

/** "Takes range breaks and retests once volatility expands." */
const breakout: Rule = (bars, p, sensitivity) => {
  const q = p.breakout;
  const end = bars.length - 1;
  const last = bars[end];
  const need = graded(q.minExpansion, sensitivity);

  /** Did bar `i` close out of the range before it, on expanded range? */
  const breakAt = (i: number) => {
    const level = highest(bars.slice(i - q.rangeBars, i));
    const range = atr(bars, p.atrBars, i - 1);
    const expansion = range > 0 ? trueRange(bars, i) / range : 0;
    return { level, range, expansion, broke: bars[i].close > level, expanded: expansion >= need };
  };

  const now = breakAt(end);
  const rangeBreak = now.broke && now.expanded;

  let retest = false;
  for (let i = end - 1; i >= end - q.retestBars && !retest; i -= 1) {
    const b = breakAt(i);
    if (!b.broke || !b.expanded) continue;
    const held = bars.slice(i + 1).every((c) => c.close > b.level);
    const touched = last.low <= b.level + q.retestAtr * b.range;
    retest = held && touched && last.close > last.open;
  }

  return {
    match: rangeBreak || retest,
    conditions: { expansion: now.expansion, closedOutside: now.broke, rangeBreak, retest },
  };
};

const RULES: Readonly<Record<StrategyKind, Rule>> = {
  "momentum-pullback": momentumPullback,
  "mean-reversion": meanReversion,
  breakout,
};

/* -------------------------------------------------------------- assessment */

/** Completed bars needed before this configuration can be assessed at all. */
export function barsNeeded(c: RuleConfig, p: StrategyParameters): number {
  const rule = {
    "momentum-pullback": Math.max(p.momentumPullback.lookbackBars, p.atrBars) + 1,
    "mean-reversion": p.meanReversion.averageBars,
    breakout: Math.max(p.breakout.rangeBars, p.atrBars + 1) + p.breakout.retestBars + 1,
  }[c.kind];
  return Math.max(
    2,
    rule,
    c.volatilityFilter ? Math.max(p.volatility.baselineBars, p.atrBars) + 1 : 0,
    // Two extra groups: one part-formed at each end is discarded.
    c.trendFilter ? (p.trend.averageBars + 3) * p.trend.factor[c.timeframe] : 0,
  );
}

/** Are the fields the rules read present and in range? */
export function rulesConfigured(c: RuleConfig): boolean {
  return (
    Object.hasOwn(RULES, c.kind ?? "") &&
    Object.hasOwn(TIMEFRAME_MS, c.timeframe ?? "") &&
    typeof c.trendFilter === "boolean" &&
    typeof c.volatilityFilter === "boolean" &&
    Number.isFinite(c.entrySensitivity) &&
    c.entrySensitivity >= 1 &&
    c.entrySensitivity <= 10
  );
}

/**
 * Does this configuration ask for an entry on these bars, and on which side?
 *
 * The setup is found first and the filters qualify it, so a refusal names the
 * setting that turned a real setup away rather than whichever ran first.
 */
export function assess(
  c: RuleConfig,
  bars: readonly Candle[],
  p: StrategyParameters,
): Assessment {
  if (!rulesConfigured(c)) return { side: null, reason: "config-incomplete", conditions: {} };

  const rule = RULES[c.kind];
  const long = rule(bars, p, c.entrySensitivity);
  const short = rule(mirror(bars), p, c.entrySensitivity);
  const side: Side | null = long.match === short.match ? null : long.match ? "long" : "short";

  const conditions: Conditions = {};
  for (const [name, setup] of [["long", long], ["short", short]] as const) {
    for (const [key, value] of Object.entries(setup.conditions)) {
      conditions[`${name}.${key}`] =
        typeof value === "number" ? Number(value.toFixed(4)) : value;
    }
  }

  let trend = 0;
  if (c.trendFilter) {
    trend = trendOf(bars, c.timeframe, p);
    conditions.trend = trend > 0 ? "up" : trend < 0 ? "down" : "none";
  }
  let normal = true;
  if (c.volatilityFilter) {
    const baseline = atr(bars, p.volatility.baselineBars);
    const ratio = baseline > 0 ? atr(bars, p.atrBars) / baseline : 0;
    normal = ratio >= p.volatility.min && ratio <= p.volatility.max;
    conditions.volatilityRatio = Number(ratio.toFixed(4));
  }

  const no = (reason: RuleRefusal): Assessment => ({ side: null, reason, conditions });
  if (side === null) return no(long.match ? "ambiguous-setup" : "no-setup");
  if (!sideAllowed(c.direction, side)) return no("direction-not-allowed");
  if (c.trendFilter && trend !== (side === "long" ? 1 : -1)) return no("trend-filter");
  if (!normal) return no("volatility-filter");
  return { side, reason: null, conditions };
}
