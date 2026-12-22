import { describe, expect, it } from "vitest";
import { parseCandleCsv } from "./dataset";
import { dayBootstrap, walk } from "./lab";

/** The search bench against cases worked out by hand. Every bar is invented. */

const T = Date.UTC(2026, 0, 2, 12);
const MIN = 60_000;
type Bar = [number, number, number, number];

/** One-minute bars, 0.40 between bid and ask. */
const data = (bars: Bar[]) =>
  parseCandleCsv(
    ["time,volume,complete,open,high,low,close,bid_open,bid_high,bid_low,bid_close,ask_open,ask_high,ask_low,ask_close",
      ...bars.map((b, i) => [T + i * MIN, 1, true, ...b, ...b.map((x) => (x - 0.2).toFixed(2)), ...b.map((x) => (x + 0.2).toFixed(2))].join(","))].join("\n"),
    { symbol: "XAUUSD", timeframe: "1m", source: "fixture", sha256: "x" },
  );
const order = { at: 0, long: true, stop: 5, target: 10, until: T + 60 * MIN };
const flat: Bar = [100, 100.5, 99.5, 100];

describe("walk", () => {
  it("buys at the ask and slips on the way in and on a stop", () => {
    // In at 100.25, stop 95.25, out at 95.20: 5.05 lost over 5.
    const t = walk(data([flat, [100, 100, 95, 95]]), order, 0.05)!;
    expect(t).toMatchObject({ exit: "stop", closedAt: T + MIN });
    expect(t.r).toBeCloseTo(-1.01, 9);
  });
  it("sells at the bid and is stopped by the ask", () => {
    // In at 99.75, stop 104.75. Mid 104.50 is ask 104.70, mid 104.60 is ask 104.80.
    const short = { ...order, long: false };
    expect(walk(data([flat, [100, 104.5, 100, 100]]), short, 0.05)).toBeNull();
    expect(walk(data([flat, [100, 104.6, 100, 100]]), short, 0.05)?.r).toBeCloseTo(-1.01, 9);
  });
  it("needs the bid at the target, and pays no slippage there", () => {
    expect(walk(data([flat, [100, 110.4, 100, 100]]), order, 0.05)).toBeNull();
    expect(walk(data([flat, [100, 110.45, 100, 100]]), order, 0.05)).toMatchObject({ exit: "target", r: 2 });
  });
  it("takes the loss when one bar reaches both", () => {
    expect(walk(data([flat, [100, 120, 90, 100]]), order, 0)?.exit).toBe("stop");
  });
  it("fills a gap at the gap", () => {
    // Bid opens at 89.80 against an entry of 100.20.
    expect(walk(data([flat, [90, 91, 89, 90]]), order, 0)?.r).toBeCloseTo(-2.08, 9);
  });
  it("closes at the first bar once time is up, for exactly its cost", () => {
    const t = walk(data([flat, flat, flat]), { ...order, target: null, until: T + 2 * MIN }, 0.05)!;
    expect(t).toMatchObject({ exit: "time", closedAt: T + 2 * MIN });
    expect(t.r).toBeCloseTo(-0.1, 9);
    expect(t.r + t.cost).toBeCloseTo(0, 9);
  });
});

describe("dayBootstrap", () => {
  const DAY = 86_400_000;
  it("gives the mean, and the same interval every time", () => {
    const ts = Array.from({ length: 200 }, (_, i) => ({ at: i * DAY, r: i % 2 ? 1 : -1 }));
    const b = dayBootstrap(ts);
    expect(b.mean).toBe(0);
    expect(b.low).toBeLessThan(0);
    expect(b.high).toBeGreaterThan(0);
    expect(dayBootstrap(ts)).toEqual(b);
  });
  it("does not count copies of one day's trades as more evidence", () => {
    const one = Array.from({ length: 50 }, (_, i) => ({ at: i * DAY, r: i % 2 ? 1 : -1 }));
    const ten = one.flatMap((t) => Array(10).fill(t));
    expect(dayBootstrap(ten).high).toBeCloseTo(dayBootstrap(one).high, 9);
  });
});
