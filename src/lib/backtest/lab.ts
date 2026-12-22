/**
 * A small, fast bench for searching entry and exit ideas on history.
 * Research only: nothing in the app imports this folder.
 */
import type { Dataset } from "./dataset";

/** Mean of `r` with a 95% interval from resampling whole days, so trades that share a day are not counted as independent evidence. */
export function dayBootstrap(
  trades: ReadonlyArray<{ at: number; r: number }>,
  rounds = 2000,
): { mean: number; low: number; high: number } {
  const days = new Map<number, { sum: number; n: number }>();
  for (const t of trades) {
    const k = Math.floor(t.at / 86_400_000);
    const d = days.get(k) ?? { sum: 0, n: 0 };
    d.sum += t.r;
    d.n += 1;
    days.set(k, d);
  }
  const xs = [...days.values()];
  if (xs.length === 0) return { mean: NaN, low: NaN, high: NaN };
  // Fixed seed: the same trades always give the same interval.
  let seed = 20261222;
  const next = () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const means: number[] = [];
  for (let i = 0; i < rounds; i += 1) {
    let sum = 0;
    let n = 0;
    for (let j = 0; j < xs.length; j += 1) {
      const d = xs[Math.floor(next() * xs.length)];
      sum += d.sum;
      n += d.n;
    }
    means.push(sum / n);
  }
  means.sort((a, b) => a - b);
  const all = xs.reduce((s, d) => ({ sum: s.sum + d.sum, n: s.n + d.n }), { sum: 0, n: 0 });
  return { mean: all.sum / all.n, low: means[Math.floor(rounds * 0.025)], high: means[Math.floor(rounds * 0.975)] };
}

export interface LabOrder {
  /** Execution bar whose open fills it. */
  at: number;
  long: boolean;
  /** Distance from the fill, in price. */
  stop: number;
  /** Distance from the fill, or null for none. */
  target: number | null;
  /** Closed at the first price at or after this. */
  until: number;
}

export interface LabTrade {
  at: number;
  closedAt: number;
  long: boolean;
  /** Net result over the distance to the stop. */
  r: number;
  /** Spread and slippage, in the same unit. Already inside `r`. */
  cost: number;
  exit: "stop" | "target" | "time";
}

/**
 * One order, one exit, on bid and ask bars. Same conventions as `replay.ts`:
 * buy at the ask, sell at the bid, slippage on everything but a target, a gap
 * fills at the gap, and the adverse extreme of a bar comes first.
 *
 * For searching quickly. Anything it finds is confirmed in `replay.ts`.
 */
export function walk(d: Dataset, o: LabOrder, slip: number): LabTrade | null {
  const s = o.long ? 1 : -1;
  const [into, out] = o.long ? [d.ask!, d.bid!] : [d.bid!, d.ask!];
  const [worst, best] = o.long ? [2, 1] : [1, 2];
  const entry = into[0][o.at] + s * slip;
  const target = o.target === null ? null : entry + s * o.target;
  const stop = entry - s * o.stop;
  const half = (j: number) => (d.ask![0][j] - d.bid![0][j]) / 2;
  const done = (j: number, price: number, exit: LabTrade["exit"]): LabTrade => ({
    at: d.time[o.at],
    closedAt: d.time[j],
    long: o.long,
    r: (s * (price - entry)) / o.stop,
    cost: (half(o.at) + half(j) + slip * (exit === "target" ? 1 : 2)) / o.stop,
    exit,
  });
  for (let j = o.at; j < d.length; j += 1) {
    const open = out[0][j];
    if (j > o.at) {
      if (s * (open - stop) <= 0) return done(j, open - s * slip, "stop");
      if (d.time[j] >= o.until) return done(j, open - s * slip, "time");
    }
    if (s * (out[worst][j] - stop) <= 0) return done(j, stop - s * slip, "stop");
    if (target !== null && s * (out[best][j] - target) >= 0) return done(j, target, "target");
  }
  return null;
}
