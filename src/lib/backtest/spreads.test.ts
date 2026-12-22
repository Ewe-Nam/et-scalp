import { describe, expect, it } from "vitest";
import { parseCandleCsv } from "./dataset";
import { spreadsBySession, spreadSessions, spreadStats } from "./spreads";

/** Worked by hand on invented prices. The measured figures are in the 04H report. */

describe("spread statistics", () => {
  it("uses nearest-rank percentiles and a strict limit", () => {
    const points = Array.from({ length: 100 }, (_, i) => 100 - i); // 1 to 100, reversed
    expect(spreadStats(points, 55)).toEqual({
      samples: 100, median: 50, mean: 50.5, p75: 75, p90: 90, p95: 95, min: 1, max: 100, aboveLimit: 0.45,
    });
    // Exactly at the limit is not above it; a fraction over is.
    expect(spreadStats([55, 55.1], 55)!.aboveLimit).toBe(0.5);
    expect(spreadStats([], 55)).toBeNull();
  });

  it("files a moment under every session it falls in", () => {
    const at = (h: number) => spreadSessions(Date.UTC(2026, 0, 6, h));
    expect(at(2)).toEqual(["Tokyo"]);
    expect(at(8)).toEqual(["Tokyo", "London"]);
    expect(at(14)).toEqual(["London", "New York", "London/New York overlap"]);
    expect(at(18)).toEqual(["New York"]);
    expect(at(23)).toEqual([]);
    // Saturday.
    expect(spreadSessions(Date.UTC(2026, 0, 10, 14))).toEqual([]);
  });

  const HEAD = "time,volume,complete,open,high,low,close";
  const SIDES = ",bid_open,bid_high,bid_low,bid_close,ask_open,ask_high,ask_low,ask_close";
  const t = Date.UTC(2026, 0, 6, 14);
  const row = (time: number, spread: number) => {
    const four = (x: number) => [x, x, x, x].map((v) => v.toFixed(3));
    return [time, 1, true, ...four(4000), ...four(4000 - spread / 2), ...four(4000 + spread / 2)].join(",");
  };
  const load = (text: string) => parseCandleCsv(text, { symbol: "XAUUSD", timeframe: "1m", source: "fixture", sha256: "x" });

  it("reads the opening bid and ask of bars inside the period only", () => {
    const d = load(`${HEAD}${SIDES}\n${row(t - 60_000, 0.4)}\n${row(t, 0.5)}\n${row(t + 60_000, 0.61)}\n`);
    const by = spreadsBySession(d, { name: "x", from: t, to: t + 60_000 });
    expect(by).toEqual({ Tokyo: [], London: [50], "New York": [50], "London/New York overlap": [50] });
  });

  it("refuses a file that never recorded a spread", () => {
    const d = load(`${HEAD}\n${[t, 1, true, 1, 1, 1, 1].join(",")}\n`);
    expect(() => spreadsBySession(d, { name: "x", from: 0, to: 1 })).toThrow(/not measured/);
  });
});
