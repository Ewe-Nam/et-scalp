import { describe, expect, it, vi } from "vitest";
import type { Candle, StrategyKind, Timeframe } from "../types";
import { OPEN_CONFIG, series, type Shape } from "./candle-fixtures";
import { aggregate, checkSeries, TIMEFRAME_MS } from "./market-data";
import { APPROVED_PAPER_PARAMETERS as P } from "./parameters";

// Stand-in rules: what is tested is everything around a rule.
vi.mock("./entry-rules", () => import("./entry-rules-fixture"));

import { assess, atr, barsNeeded, trendOf, type RuleConfig } from "./rules";

/**
 * What every entry rule shares, and the candle checks, against bars with a
 * known answer.
 */

const NOW = Date.UTC(2026, 0, 2, 12, 0, 0);
const cfg = (over: Partial<RuleConfig> = {}): RuleConfig => ({ ...OPEN_CONFIG, ...over });
const bars = (shape: Shape, side: "long" | "short" = "long") =>
  series(shape, { now: NOW, side }).candles;

describe("a rule and its two sides", () => {
  it("finds its setup, and mirrors exactly for a falling market", () => {
    for (const [kind, shape, side] of [
      ["momentum-pullback", "pullback", "long"], ["breakout", "spike", "long"], ["mean-reversion", "spike", "short"],
    ] as const) {
      expect(assess(cfg({ kind }), bars(shape), P).side).toBe(side);
      expect(assess(cfg({ kind }), bars(shape, "short"), P).side).toBe(side === "long" ? "short" : "long");
      expect(assess(cfg({ kind }), bars("flat"), P).side).toBeNull();
    }
  });

  it("gives the same answer to the same bars every time", () => {
    const first = assess(cfg(), bars("pullback"), P);
    for (let i = 0; i < 20; i += 1) expect(assess(cfg(), bars("pullback"), P)).toEqual(first);
  });

  it("reports the conditions behind a refusal", () => {
    const a = assess(cfg(), bars("flat"), P);
    expect(a.reason).toBe("no-setup");
    expect(a.conditions["long.match"]).toBe(false);
    expect(typeof a.conditions["long.expansion"]).toBe("number");
  });
});

describe("the filters", () => {
  it("direction refuses the other side and says so", () => {
    expect(assess(cfg({ direction: "long" }), bars("pullback"), P).side).toBe("long");
    const a = assess(cfg({ direction: "short" }), bars("pullback"), P);
    expect(a).toMatchObject({ side: null, reason: "direction-not-allowed" });
  });

  it("trend passes a setup with the higher timeframe and refuses one without", () => {
    expect(trendOf(bars("pullback"), "5m", P)).toBe(1);
    expect(trendOf(bars("pullback", "short"), "5m", P)).toBe(-1);
    expect(assess(cfg({ trendFilter: true }), bars("pullback"), P).side).toBe("long");

    // Selling a spike up: the same setup with the filter off is taken.
    const fade = cfg({ kind: "mean-reversion" });
    expect(assess(fade, bars("spike"), P).side).toBe("short");
    expect(assess({ ...fade, trendFilter: true }, bars("spike"), P).reason).toBe("trend-filter");
  });

  it("volatility refuses range outside its bounds, high and low", () => {
    const on = cfg({ volatilityFilter: true });
    expect(assess(on, bars("pullback"), P).side).toBe("long");
    const tight = (min: number, max: number) => ({
      ...P,
      volatility: { ...P.volatility, min, max },
    });
    expect(assess(on, bars("pullback"), tight(0.1, 0.5)).reason).toBe("volatility-filter");
    expect(assess(on, bars("pullback"), tight(3, 9)).reason).toBe("volatility-filter");
    // Off means not consulted at all.
    expect(assess(cfg(), bars("pullback"), tight(3, 9)).side).toBe("long");
  });

  it("passes sensitivity to the rule", () => {
    const at = (entrySensitivity: number) => assess(cfg({ kind: "breakout", entrySensitivity }), bars("spike"), P).side;
    expect(at(1)).toBeNull();
    expect(at(10)).toBe("long");
  });

  it("refuses an incomplete configuration instead of defaulting it", () => {
    for (const over of [
      { entrySensitivity: undefined },
      { entrySensitivity: 11 },
      { trendFilter: undefined },
      { timeframe: "1h" },
      { kind: "toString" },
    ]) {
      const a = assess(cfg(over as unknown as Partial<RuleConfig>), bars("pullback"), P);
      expect(a.reason).toBe("config-incomplete");
    }
  });
});

describe("arithmetic", () => {
  const bar = (i: number, o: number, h: number, l: number, c: number): Candle => ({
    time: i * 300_000, open: o, high: h, low: l, close: c, volume: 1, complete: true,
  });

  it("true range includes the gap from the previous close", () => {
    // Ranges: max(12,10)-min(11,10)=2, then max(12,11.5)-min(8,11.5)=4.
    const b = [bar(0, 10, 10, 10, 10), bar(1, 11, 12, 11, 11.5), bar(2, 9, 12, 8, 9)];
    expect(atr(b, 2)).toBe(3);
  });

  it("aggregates whole groups only", () => {
    // Bars 1..7 in threes: 1-2 is part of a group, 3-5 is whole, 6-7 is not.
    const b = [1, 2, 3, 4, 5, 6, 7].map((i) => bar(i, i, i + 1, i - 1, i + 0.5));
    const out = aggregate(b, 300_000, 3);
    expect(out).toHaveLength(1);
    expect(out[0]).toMatchObject({ time: 900_000, open: 3, high: 6, low: 2, close: 5.5 });
  });

  it("asks for enough bars that no rule reads past the start", () => {
    for (const kind of ["momentum-pullback", "mean-reversion", "breakout"] as StrategyKind[]) {
      for (const timeframe of ["1m", "5m", "15m"] as Timeframe[]) {
        for (const on of [true, false]) {
          const c = cfg({ kind, timeframe, trendFilter: on, volatilityFilter: on });
          const n = barsNeeded(c, P);
          const s = series("spike", { now: NOW, timeframe }).candles.slice(-n);
          expect(s).toHaveLength(n);
          const a = assess(c, s, P);
          for (const v of Object.values(a.conditions)) {
            if (typeof v === "number") expect(Number.isFinite(v)).toBe(true);
          }
          if (on) expect(trendOf(series("pullback", { now: NOW, timeframe }).candles.slice(-n), timeframe, P)).toBe(1);
        }
      }
    }
  });
});

describe("checking the candles", () => {
  const want = {
    symbol: "XAUUSD", timeframe: "5m" as Timeframe, feed: "live" as const, minBars: 30, now: NOW,
  };
  const live = () => series("pullback", { now: NOW, mode: "live" });
  const reason = (s: ReturnType<typeof live> | undefined, over = {}) => {
    const r = checkSeries(s, { ...want, ...over });
    return r.ok ? "ok" : r.reason;
  };

  it("accepts a current series and dates it by its newest completed bar", () => {
    expect(checkSeries(live(), want)).toMatchObject({ ok: true, closedAt: NOW, gaps: 0 });
  });

  it("refuses a missing series", () => {
    expect(reason(undefined)).toBe("candles-unavailable");
  });

  it("refuses simulated bars on a live desk, and the reverse", () => {
    expect(reason({ ...live(), mode: "simulated" })).toBe("candle-source-mismatch");
    expect(reason(live(), { feed: "simulated" })).toBe("candle-source-mismatch");
  });

  it("refuses bars filed under the wrong symbol or timeframe", () => {
    expect(reason(live(), { symbol: "EURUSD" })).toBe("candles-malformed");
    expect(reason(live(), { timeframe: "1m" })).toBe("candles-malformed");
  });

  it("never reads the forming bar, whatever the venue called it", () => {
    const s = live();
    const forming = { ...s.candles[s.candles.length - 1], time: NOW, close: 9999, high: 9999 };
    for (const complete of [false, true, undefined]) {
      const r = checkSeries({ ...s, candles: [...s.candles, { ...forming, complete }] }, want);
      expect(r).toMatchObject({ ok: true, closedAt: NOW });
    }
  });

  it("treats a bar not marked complete as unfinished", () => {
    const s = live();
    s.candles.forEach((c) => delete c.complete);
    expect(reason(s)).toBe("candles-insufficient");
  });

  it("refuses a series whose next bar is overdue", () => {
    const step = TIMEFRAME_MS["5m"];
    expect(reason(live(), { now: NOW + step + 60_000 })).toBe("ok");
    expect(reason(live(), { now: NOW + step + 60_001 })).toBe("candles-stale");
  });

  it("refuses too few bars", () => {
    expect(reason(live(), { minBars: 1000 })).toBe("candles-insufficient");
  });

  it("refuses a gap at the newest bar and counts one further back", () => {
    const newest = live();
    newest.candles.splice(-2, 1);
    expect(reason(newest)).toBe("candle-gap");
    const older = live();
    older.candles.splice(-40, 3);
    expect(checkSeries(older, want)).toMatchObject({ ok: true, gaps: 3 });
  });

  it("refuses bars that are out of order, duplicated or impossible", () => {
    const broken: Array<(c: Candle[]) => void> = [
      (c) => c.reverse(),
      (c) => { c[5].time = c[4].time; },
      (c) => { c[5].close = Number.NaN; },
      (c) => { c[5].high = c[5].low - 1; },
      (c) => { c[5].time += 1; },
      (c) => { c[5].low = 0; },
    ];
    for (const spoil of broken) {
      const s = live();
      spoil(s.candles);
      expect(reason(s)).toBe("candles-malformed");
    }
  });
});
