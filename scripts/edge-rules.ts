/**
 * Master 05: the candidate rules, shared by the search and the validation so
 * that both run the same code. Research only: nothing in the app imports this.
 */
import { indexAt } from "../src/lib/backtest/dataset";
import { readHistory } from "../src/lib/backtest/history";
import { walk, type LabTrade } from "../src/lib/backtest/lab";
import { sessionOpen, wallClock } from "../src/lib/strategy/sessions";

export type Kind = "momentum-pullback" | "mean-reversion" | "breakout";
export type Config = Record<string, number>;
export type Grid = Record<string, ReadonlyArray<number>>;
export const SESSION = ["any", "Tokyo", "London", "New York"];
type Side = -1 | 0 | 1;

/** Everything needed to run a configuration on entries from `start` to `end`. */
export function bench(start: number, end: number) {
  const M15 = 900_000;
  const SLIP = 0.05;

  const bars = readHistory("15m");
  const fine = readHistory("1m");
  const n = indexAt(bars, end);
  const [O, H, L, C] = bars.mid;

  /* features, each using bars up to and including i */
  const tr = new Float64Array(n), sma = (x: Float64Array, w: number) => {
    const out = new Float64Array(n).fill(NaN); let s = 0;
    for (let i = 0; i < n; i += 1) { s += x[i]; if (i >= w) s -= x[i - w]; if (i >= w - 1) out[i] = s / w; }
    return out;
  };
  for (let i = 1; i < n; i += 1) tr[i] = Math.max(H[i], C[i - 1]) - Math.min(L[i], C[i - 1]);
  const atr = sma(tr, 14), atrSlow = sma(tr, 96), mean20 = sma(C, 20);
  const sd20 = new Float64Array(n);
  for (let i = 19; i < n; i += 1) { let v = 0; for (let j = i - 19; j <= i; j += 1) v += (C[j] - mean20[i]) ** 2; sd20[i] = Math.sqrt(v / 20); }
  const hh = (i: number, w: number) => { let m = -Infinity; for (let j = i - w; j < i; j += 1) if (H[j] > m) m = H[j]; return m; };
  const ll = (i: number, w: number) => { let m = Infinity; for (let j = i - w; j < i; j += 1) if (L[j] < m) m = L[j]; return m; };
  const eff = (i: number, w: number) => { let p = 0; for (let j = i - w + 1; j <= i; j += 1) p += Math.abs(C[j] - C[j - 1]); return p > 0 ? Math.abs(C[i] - C[i - w]) / p : 0; };
  /** Direction of a 20-bar average on a higher timeframe, completed bars only. */
  function trend(factor: number): Int8Array {
    const span = M15 * factor, out = new Int8Array(n), closes: number[] = [];
    let group = -1, last = NaN;
    for (let i = 0; i < n; i += 1) {
      const g = Math.floor(bars.time[i] / span);
      if (g !== group) { if (group >= 0) closes.push(last); group = g; }
      last = C[i];
      const done = bars.time[i] + M15 === (g + 1) * span;
      const x = done ? [...closes.slice(-20), last] : closes.slice(-21);
      if (x.length < 21) continue;
      const now = x.slice(1).reduce((a, b) => a + b, 0) / 20, was = x.slice(0, 20).reduce((a, b) => a + b, 0) / 20;
      out[i] = x[20] > now && now > was ? 1 : x[20] < now && now < was ? -1 : 0;
    }
    return out;
  }
  const h1 = trend(4), h4 = trend(16);
  const ny = Array.from({ length: n }, (_, i) => wallClock(bars.time[i] + M15, "America/New_York"));
  const at = (i: number) => bars.time[i] + M15;
  const tokyo = new Uint8Array(n), london = new Uint8Array(n), newYork = new Uint8Array(n);
  for (let i = 0; i < n; i += 1) { tokyo[i] = +sessionOpen("Tokyo", at(i)); london[i] = +sessionOpen("London", at(i)); newYork[i] = +sessionOpen("New York", at(i)); }

  /** Same shape for all: every rule is written for a long on `s`-signed prices. */
  const RULES: Record<Kind, { grid: Grid; side: (i: number, g: Config) => Side }> = {
    // A trend on 1h (and optionally 4h), a dip of `dip` ATR from the recent
    // extreme that stays shallower than `deep`, then a close through the last bar.
    "momentum-pullback": {
      grid: { h4: [0, 1], look: [12, 24], dip: [1, 2], maxExt: [1.5, 99], stop: [1.5, 2.5, 4], target: [2, 4, 0], session: [0, 1, 2, 3] },
      side: (i, g) => {
        const s = h1[i] as Side;
        if (!s || (g.h4 && h4[i] !== s)) return 0;
        const a = atr[i], top = s > 0 ? hh(i, g.look) : ll(i, g.look);
        let low = s > 0 ? L[i] : H[i], seen = false;
        for (let j = i - g.look; j < i; j += 1) {
          if ((s > 0 ? H[j] : L[j]) === top) { seen = true; low = s > 0 ? L[i] : H[i]; continue; }
          if (seen) low = s > 0 ? Math.min(low, L[j]) : Math.max(low, H[j]);
        }
        const dip = (s * (top - low)) / a;
        if (dip < g.dip || dip > g.dip + 2) return 0;
        if (s * (C[i] - O[i]) <= 0 || s * (C[i] - (s > 0 ? H[i - 1] : L[i - 1])) <= 0) return 0;
        return (s * (C[i] - mean20[i])) / a <= g.maxExt ? s : 0;
      },
    },
    // A stretch from the 20-bar average, faded, optionally only in a range, only
    // with a reversal bar, or only with the 4h trend.
    "mean-reversion": {
      grid: { z: [2, 2.5, 3], range: [0.2, 0.35, 1], confirm: [0, 1], h4: [0, 1, -1], stop: [1.5, 2.5, 4], target: [1, 2, 0], session: [0, 1, 2, 3] },
      side: (i, g) => {
        const z = (k: number) => (C[k] - mean20[k]) / sd20[k];
        const from = g.confirm ? i - 1 : i;
        const s = (z(from) <= -g.z ? 1 : z(from) >= g.z ? -1 : 0) as Side;
        if (!s) return 0;
        if (g.confirm && (s * (C[i] - O[i]) <= 0 || s * (C[i] - C[i - 1]) <= 0)) return 0;
        if (eff(i, 32) > g.range) return 0;
        if (g.h4 === 1 && h4[i] !== s) return 0;
        if (g.h4 === -1 && h4[i] === -s) return 0;
        return s;
      },
    },
    // The first close out of a range of `bars`, optionally from a quiet range,
    // with the 1h trend, on an expanded bar that has not already run too far.
    breakout: {
      grid: { bars: [16, 32, 96], quiet: [0.9, 99], h1: [0, 1], expand: [0, 1.5], stop: [1.5, 2.5, 4], target: [2, 4, 0], session: [0, 1, 2, 3] },
      side: (i, g) => {
        const up = hh(i, g.bars), down = ll(i, g.bars);
        const s = (C[i] > up ? 1 : C[i] < down ? -1 : 0) as Side;
        if (!s) return 0;
        if (g.h1 && h1[i] !== s) return 0;
        if (tr[i] < g.expand * atr[i - 1]) return 0;
        if (atr[i - 1] / atrSlow[i - 1] > g.quiet) return 0;
        return Math.abs(C[i] - (s > 0 ? up : down)) <= 1.5 * atr[i - 1] ? s : 0;
      },
    },
  };

  const from = indexAt(bars, start);
  const firstFine = new Int32Array(n);
  for (let i = from, j = 0; i < n; i += 1) { while (j < fine.length && fine.time[j] < at(i)) j += 1; firstFine[i] = j; }
  const flat = new Float64Array(n); // 16:45 New York that day
  for (let i = from; i < n; i += 1) flat[i] = at(i) + (16 * 60 + 45 - ny[i].minute) * 60_000 + (ny[i].minute >= 17 * 60 ? 86_400_000 : 0);

  function run(g: Config, sides: Int8Array, maxSpread = Infinity): LabTrade[] {
    const out: LabTrade[] = [];
    let free = 0;
    for (let i = from; i < n; i += 1) {
      const s = sides[i];
      if (!s || at(i) < free) continue;
      const open = g.session === 0 ? tokyo[i] || london[i] || newYork[i] : g.session === 1 ? tokyo[i] : g.session === 2 ? london[i] : newYork[i];
      // At least an hour to work in before the day is flattened.
      if (!open || flat[i] - at(i) < 3_600_000) continue;
      const j = firstFine[i];
      if (j >= fine.length || fine.time[j] - at(i) > 120_000) continue;
      if (fine.ask![0][j] - fine.bid![0][j] > maxSpread + 1e-9) continue;
      const stop = g.stop * atr[i];
      const t = walk(fine, { at: j, long: s > 0, stop, target: g.target ? g.target * stop : null, until: flat[i] }, SLIP);
      if (!t) continue;
      out.push(t);
      free = t.closedAt;
    }
    return out;
  }

  const sidesFor = (kind: Kind, g: Config): Int8Array => {
    const sides = new Int8Array(n);
    for (let i = from; i < n; i += 1) sides[i] = RULES[kind].side(i, g);
    return sides;
  };
  return { RULES, sidesFor, run, bars, fine, entryAt: at };
}
