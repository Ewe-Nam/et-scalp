import { describe, expect, it } from "vitest";
import type { Candle, StrategyKind, Timeframe } from "../types";
import { OPEN_CONFIG, series, type Shape } from "./candle-fixtures";
import { aggregate, checkSeries, TIMEFRAME_MS } from "./market-data";
import { graded, PROPOSED_PARAMETERS as P } from "./parameters";
import { assess, atr, barsNeeded, trendOf, type RuleConfig } from "./rules";

/**
 * The entry rules and the candle checks, against bars with a known answer.
 *
 * What is tested is that each rule does what it says. Nothing here measures,
 * or says anything about, whether trading on it would make money.
 */

const NOW = Date.UTC(2026, 0, 2, 12, 0, 0);
const cfg = (over: Partial<RuleConfig> = {}): RuleConfig => ({ ...OPEN_CONFIG, ...over });
const bars = (shape: Shape, side: "long" | "short" = "long") =>
  series(shape, { now: NOW, side }).candles;

describe("three different strategies", () => {
  const verdicts = (shape: Shape) =>
    Object.fromEntries(
      (["momentum-pullback", "mean-reversion", "breakout"] as StrategyKind[]).map((kind) => [
        kind,
        assess(cfg({ kind }), bars(shape), P).side,
      ]),
    );

  it("answer the same bars differently", () => {
    expect(verdicts("pullback")).toEqual({
      "momentum-pullback": "long",
      "mean-reversion": null,
      breakout: null,
    });
    // One bar, opposite trades: the break is bought and the stretch is sold.
    expect(verdicts("spike")).toEqual({
      "momentum-pullback": null,
      "mean-reversion": "short",
      breakout: "long",
    });
    expect(verdicts("retest")).toMatchObject({ breakout: "long" });
    expect(verdicts("flat")).toEqual({
      "momentum-pullback": null,
      "mean-reversion": null,
      breakout: null,
    });
  });

  it("mirror exactly for a falling market", () => {
    expect(assess(cfg(), bars("pullback", "short"), P).side).toBe("short");
    expect(assess(cfg({ kind: "breakout" }), bars("spike", "short"), P).side).toBe("short");
    expect(assess(cfg({ kind: "breakout" }), bars("retest", "short"), P).side).toBe("short");
    expect(assess(cfg({ kind: "mean-reversion" }), bars("spike", "short"), P).side).toBe("long");
  });

  it("give the same answer to the same bars every time", () => {
    const first = assess(cfg(), bars("pullback"), P);
    for (let i = 0; i < 20; i += 1) expect(assess(cfg(), bars("pullback"), P)).toEqual(first);
  });

  it("report the conditions behind a refusal", () => {
    const a = assess(cfg(), bars("flat"), P);
    expect(a.reason).toBe("no-setup");
    expect(a.conditions["long.clearLeg"]).toBe(false);
    expect(typeof a.conditions["long.legAtr"]).toBe("number");
  });
});

describe("each condition is needed", () => {
  const edit = (shape: Shape, change: (b: Candle[]) => void) => {
    const b = bars(shape);
    change(b);
    return b;
  };
  const last = (b: Candle[]) => b[b.length - 1];

  it("pullback: no entry until a bar closes back above the previous one", () => {
    const b = bars("pullback").slice(0, -1);
    const a = assess(cfg(), b, P);
    expect(a.side).toBeNull();
    expect(a.conditions["long.pulledBack"]).toBe(true);
    expect(a.conditions["long.resumed"]).toBe(false);
  });

  it("pullback: no entry when the retracement is no longer shallow", () => {
    const b = edit("pullback", (x) => {
      const unit = 1.5;
      x[x.length - 2].low -= 4 * unit;
    });
    const a = assess(cfg(), b, P);
    expect(a.side).toBeNull();
    expect(a.conditions["long.shallow"]).toBe(false);
  });

  it("breakout: a close outside the range without expansion is not a break", () => {
    const b = edit("spike", (x) => {
      const range = x.slice(-21, -1);
      const top = Math.max(...range.map((c) => c.high));
      Object.assign(last(x), { close: top + 0.01, high: top + 0.02 });
    });
    const a = assess(cfg({ kind: "breakout" }), b, P);
    expect(a.conditions["long.closedOutside"]).toBe(true);
    expect(a.side).toBeNull();
  });

  it("breakout: a wick outside the range is not a break", () => {
    const b = edit("spike", (x) => {
      last(x).close = last(x).open;
    });
    expect(assess(cfg({ kind: "breakout" }), b, P).side).toBeNull();
  });

  it("breakout: a retest fails once a bar closes back inside", () => {
    const b = edit("retest", (x) => {
      const mid = x[x.length - 2];
      mid.close -= 6;
      mid.low = mid.close - 0.1;
    });
    expect(assess(cfg({ kind: "breakout" }), b, P).conditions["long.retest"]).toBe(false);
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

  it("sensitivity only ever loosens", () => {
    for (const kind of ["momentum-pullback", "mean-reversion", "breakout"] as StrategyKind[]) {
      for (const shape of ["pullback", "spike", "retest", "flat"] as Shape[]) {
        const matched = Array.from({ length: 10 }, (_, i) => {
          const a = assess(cfg({ kind, entrySensitivity: i + 1 }), bars(shape), P);
          return a.side !== null;
        });
        expect(matched, `${kind} on ${shape}`).toEqual([...matched].sort());
      }
    }
    expect(graded(P.meanReversion.minDeviations, 1)).toBe(2.5);
    expect(graded(P.meanReversion.minDeviations, 10)).toBe(1.5);
  });

  it("sensitivity changes a decision", () => {
    const picky = { ...P, breakout: { ...P.breakout, minExpansion: { selective: 9, permissive: 2 } } };
    const at = (entrySensitivity: number) =>
      assess(cfg({ kind: "breakout", entrySensitivity }), bars("spike"), picky).side;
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
