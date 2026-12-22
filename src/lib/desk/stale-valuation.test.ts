import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { computeMetrics } from "../metrics";
import { DEFAULT_RULES } from "../mock/seed";
import { QUOTE_STALE_MS, type Quote, type QuoteProblem, type QuoteSnapshot } from "../quotes/types";
import { TEST_OPERATOR } from "../sim/admission-fixtures";
import type { SimulatedPosition } from "../types";
import { frozenValuation } from "../valuation";
import { accountFixture, PROVIDER, strategyFixture } from "./a4-fixtures";
import { setAllLoops, syncLoops } from "./loops";
import { advance, applyCommand, applyQuoteSnapshot, markFeedFailure, seedDeskData } from "./reduce";
import type { DeskData } from "./types";

/**
 * Master 04H.1. A quote no order could trade on must not value a position.
 *
 * Each case goes the way a tick does: a snapshot is applied, then the desk is
 * stepped. Prices are invented, times are fixed, and no Durable Object runs.
 */

const T0 = Date.UTC(2026, 11, 21, 18, 0, 0);
beforeEach(() => void vi.useFakeTimers({ toFake: ["Date"], now: T0 }));
afterEach(() => void vi.useRealTimers());

const quote = (symbol: string, bid: number, ask: number, at: number, over: Partial<Quote> = {}): Quote => ({
  symbol, instrument: symbol, bid, ask, mid: (bid + ask) / 2, spread: ask - bid, quotedAt: at, tradeable: true, ...over,
});
const snap = (now: number, quotes: Quote[], problems: Record<string, QuoteProblem> = {}): QuoteSnapshot => ({
  quotes: Object.fromEntries(quotes.map((q) => [q.symbol, q])),
  problems, unsupported: [], fetchedAt: now, source: "test",
});

/** 0.1 lots of gold: a dollar is worth 10. Bought at 4000.20, last marked 3999.80. */
const gold = (over: Partial<SimulatedPosition> = {}): SimulatedPosition => ({
  id: "g1", ticket: "G1", accountId: "acc-1", strategyId: "str-1", symbol: "XAUUSD", direction: "long",
  lots: 0.1, initialLots: 0.1, entryPrice: 4000.2, currentPrice: 3999.8, markedAt: T0, stopLoss: 3990,
  takeProfits: [{ label: "TP1", price: 4010, closePercent: 100, hit: false }],
  pipSize: 0.1, pipValue: 10, openedAt: new Date(T0 - 60_000).toISOString(), status: "Open",
  orderType: "Market", spreadPoints: 40, slippagePoints: 0, markedToMarket: true, priceBasis: "quote", ...over,
});
const euro = (over: Partial<SimulatedPosition> = {}) =>
  gold({
    id: "e1", ticket: "E1", accountId: "acc-2", symbol: "EURUSD", entryPrice: 1.1, currentPrice: 1.1,
    stopLoss: 1.09, takeProfits: [], pipSize: 0.0001, ...over,
  });

const RULES = {
  ...DEFAULT_RULES, partials: [], maxHoldingMinutes: 0,
  breakEven: { enabled: false, triggerPips: 0, offsetPips: 0 },
  trailing: { enabled: false, startPips: 0, distancePips: 0 },
};
function desk(positions: SimulatedPosition[], rules = RULES): DeskData {
  const base: DeskData = {
    ...seedDeskData(), providers: [PROVIDER], accounts: [accountFixture("acc-1"), accountFixture("acc-2")],
    defaults: rules, overrides: {}, accountLoops: {}, positions,
    strategies: [strategyFixture({ accountIds: ["acc-1", "acc-2"] })],
  };
  return setAllLoops(syncLoops(base, T0), "Running", T0);
}
const tick = (d: DeskData, now: number, quotes: Quote[], problems?: Record<string, QuoteProblem>) =>
  advance(applyQuoteSnapshot(d, snap(now, quotes, problems), now), now, () => 0.5, TEST_OPERATOR);
const equity = (d: DeskData, id = "acc-1") => d.accounts.find((a) => a.id === id)!.equity;
const notices = (r: ReturnType<typeof tick>) => r.events.filter((e) => e.type === "connection.error");

/** Bids and asks far from the last mark, so any leak shows. */
const LOW = [3000, 3000.4] as const;
const HIGH = [5000, 5000.4] as const;
const now = T0 + 30_000;

describe("a usable quote", () => {
  it("moves the mark, its time and the equity", () => {
    const { data } = tick(desk([gold()]), now, [quote("XAUUSD", 4001.2, 4001.6, now - 1_000)]);
    expect(data.positions[0]).toMatchObject({ currentPrice: 4001.2, markedAt: now - 1_000 });
    expect(data.positions[0].unmanaged).toBeUndefined();
    expect(equity(data)).toBe(10_010);
  });

  it("is still usable at exactly the age limit, and not a millisecond later", () => {
    const at = (age: number) =>
      applyQuoteSnapshot(desk([gold()]), snap(now, [quote("XAUUSD", 4001.2, 4001.6, now - age)]), now).positions[0];
    expect(at(QUOTE_STALE_MS)).toMatchObject({ currentPrice: 4001.2, markedAt: now - QUOTE_STALE_MS });
    expect(at(QUOTE_STALE_MS + 1)).toMatchObject({ currentPrice: 3999.8, markedAt: T0 });
  });
});

const bad: Array<[string, (p: readonly [number, number]) => Quote, QuoteProblem]> = [
  ["stale", ([b, a]) => quote("XAUUSD", b, a, now - QUOTE_STALE_MS - 1), "quote-stale"],
  ["no bid", ([, a]) => quote("XAUUSD", undefined as unknown as number, a, now), "quote-side-missing"],
  ["no ask", ([b]) => quote("XAUUSD", b, undefined as unknown as number, now), "quote-side-missing"],
  ["NaN", ([b]) => quote("XAUUSD", b, Number.NaN, now), "quote-side-missing"],
  ["infinite", ([b]) => quote("XAUUSD", b, Infinity, now), "quote-side-missing"],
  ["zero", ([, a]) => quote("XAUUSD", 0, a, now), "quote-invalid"],
  ["negative", ([, a]) => quote("XAUUSD", -1, a, now), "quote-invalid"],
  ["crossed", ([b, a]) => quote("XAUUSD", a, b, now), "quote-invalid"],
  ["no timestamp", ([b, a]) => quote("XAUUSD", b, a, undefined as unknown as number), "quote-stale"],
  ["NaN timestamp", ([b, a]) => quote("XAUUSD", b, a, Number.NaN), "quote-stale"],
  ["future timestamp", ([b, a]) => quote("XAUUSD", b, a, now + QUOTE_STALE_MS + 1), "quote-invalid"],
  ["untradeable", ([b, a]) => quote("XAUUSD", b, a, now, { tradeable: false }), "quote-untradeable"],
];

describe.each(bad)("an unusable quote: %s", (_name, make, reason) => {
  it.each([["far below the stop", LOW], ["far above the target", HIGH]])("%s changes nothing", (_n, prices) => {
    const before = desk([gold()]);
    const q = make(prices);

    // Applying it alone must already leave the valuation be.
    const applied = applyQuoteSnapshot(before, snap(now, [q]), now);
    expect(applied.positions).toEqual(before.positions);
    expect(equity(applied)).toBe(9_996);

    const { data, events } = tick(before, now, [q]);
    expect(data.closedTrades).toHaveLength(0);
    expect(events.filter((e) => /stop|order/.test(e.type))).toEqual([]);
    expect(data.positions[0]).toEqual({
      ...gold(), unmanaged: { reason, since: T0, told: false },
    });
    expect(equity(data)).toBe(9_996);
    const m = computeMetrics(data.accounts[0], [data.positions[0]], [], RULES, now);
    expect(m.unrealizedPnl).toBeCloseTo(-4, 6);
    expect(m.dailyLossUsed).toBeCloseTo(4, 6);
    const was = computeMetrics({ ...before.accounts[0], equity: 9_996 }, before.positions, [], RULES, now);
    expect(m.openExposure).toBe(was.openExposure);
    expect(m.openExposurePct).toBe(was.openExposurePct);
  });
});

describe("the rest of position management", () => {
  it("does not trail a stop, move it to break-even or time a position out on a stale price", () => {
    const rules = {
      ...RULES, maxHoldingMinutes: 1,
      breakEven: { enabled: true, triggerPips: 1, offsetPips: 0 },
      trailing: { enabled: true, startPips: 1, distancePips: 5 },
    };
    const p = gold({ takeProfits: [] });
    const stale = tick(desk([p], rules), now, [quote("XAUUSD", ...HIGH, now - 21_000)]);
    expect(stale.data.positions[0].stopLoss).toBe(3990);
    expect(stale.data.closedTrades).toHaveLength(0);
  });

  it("does not re-anchor an older position to a stale price", () => {
    const old = gold({ markedToMarket: false, priceBasis: undefined, markedAt: undefined, entryPrice: 2400, currentPrice: 2401, stopLoss: 2390, takeProfits: [] });
    const held = tick(desk([old]), now, [quote("XAUUSD", ...LOW, now - 21_000)]);
    expect(held.data.positions[0]).toMatchObject({ entryPrice: 2400, currentPrice: 2401, stopLoss: 2390, markedToMarket: false });
    const fresh = tick(held.data, now + 5_000, [quote("XAUUSD", 4000, 4000.4, now + 5_000)]);
    expect(fresh.data.positions[0]).toMatchObject({ entryPrice: 3999, currentPrice: 4000, stopLoss: 3989, markedToMarket: true });
  });

  it("comes back with a fresh quote, and applies the stop at the price then", () => {
    const held = tick(desk([gold()]), now, [quote("XAUUSD", ...LOW, now - 21_000)]);
    const later = now + 5_000;
    const ok = tick(held.data, later, [quote("XAUUSD", 4002.2, 4002.6, later)]);
    expect(ok.data.positions[0]).toEqual(gold({ currentPrice: 4002.2, markedAt: later }));
    expect(equity(ok.data)).toBe(10_020);

    const hit = tick(held.data, later, [quote("XAUUSD", 3985, 3985.4, later)]);
    // The bid less five points: 04H's fill, unchanged.
    expect(hit.data.closedTrades[0]).toMatchObject({ exitReason: "Stop loss", exitPrice: 3984.95 });
  });

  it("refuses a manual close and says which price was the trouble", () => {
    const d = applyQuoteSnapshot(desk([gold()]), snap(T0, [quote("XAUUSD", ...LOW, T0 - 21_000)]), T0);
    const r = applyCommand(d, { type: "closePosition", id: "g1" }, { operatorId: TEST_OPERATOR, now: T0 });
    expect(r.data.positions).toHaveLength(1);
    expect(r.data.closedTrades).toHaveLength(0);
    expect(r.events[0].details).toMatchObject({ reason: "quote-stale" });
  });
});

describe("one symbol's trouble stays its own", () => {
  const stale = quote("XAUUSD", ...LOW, now - 21_000);
  const fresh = quote("EURUSD", 1.101, 1.1011, now);

  it("another symbol, on the same account and on another, keeps its market price", () => {
    const { data } = tick(desk([gold(), euro({ id: "e0", accountId: "acc-1" }), euro()]), now, [stale, fresh]);
    expect(data.positions.map((p) => [p.id, p.currentPrice, p.unmanaged?.reason])).toEqual([
      ["g1", 3999.8, "quote-stale"], ["e0", 1.101, undefined], ["e1", 1.101, undefined],
    ]);
    // Ten pips on 0.1 lots is 10. The first account also holds gold at -4.
    expect(equity(data, "acc-1")).toBe(10_006);
    expect(equity(data, "acc-2")).toBe(10_010);
  });

  it("another account's stop still works", () => {
    const { data } = tick(desk([gold(), euro({ stopLoss: 1.1015 })]), now, [stale, fresh]);
    expect(data.closedTrades.map((t) => t.accountId)).toEqual(["acc-2"]);
    expect(data.positions.map((p) => p.id)).toEqual(["g1"]);
  });

  it("a price the provider refused is not used even if one came with it", () => {
    const q = quote("XAUUSD", ...LOW, now);
    const { data } = tick(desk([gold()]), now, [q, fresh], { XAUUSD: "quote-precision" });
    expect(data.positions[0]).toMatchObject({ currentPrice: 3999.8, unmanaged: { reason: "quote-precision" } });
    expect(data.closedTrades).toHaveLength(0);
  });
});

describe("telling the operator", () => {
  it("flags a frozen valuation at once, by account, with the age of its price", () => {
    const { data } = tick(desk([gold(), euro()]), now, [quote("EURUSD", 1.101, 1.1011, now)]);
    expect(frozenValuation(data.positions, "acc-1")).toEqual({ symbols: ["XAUUSD"], positions: 1, since: T0 });
    expect(frozenValuation(data.positions, "acc-2")).toBeNull();
    expect(frozenValuation(data.positions)).toEqual({ symbols: ["XAUUSD"], positions: 1, since: T0 });
  });

  it.each([
    ["missing", [], {}, "quote-missing"],
    ["refused", [], { XAUUSD: "quote-side-missing" }, "quote-side-missing"],
    ["closed, with a moving clock", "closed", {}, "quote-untradeable"],
  ] as const)("journals a symbol that is %s once, though the feed itself is live", (_n, quotes, problems, reason) => {
    let d = desk([gold()]);
    const seen: unknown[] = [];
    // Every tick is a new snapshot, as on a working feed.
    for (let t = T0 + 2_500; t <= T0 + 120_000; t += 2_500) {
      const sent = quotes === "closed" ? [quote("XAUUSD", ...LOW, t, { tradeable: false })] : [];
      const r = tick(d, t, sent, problems);
      d = r.data;
      for (const e of notices(r)) seen.push([t - T0, e.accountId, e.symbol, e.details?.reason, e.details?.lastValidMark, e.details?.since]);
    }
    expect(seen).toEqual([[62_500, "acc-1", "XAUUSD", reason, 3999.8, new Date(T0).toISOString()]]);

    const at = T0 + 125_000;
    const back = tick(d, at, [quote("XAUUSD", 4001.2, 4001.6, at)]);
    expect(notices(back).map((e) => e.details?.unmanagedMs)).toEqual([125_000]);
    expect(back.data.positions[0].unmanaged).toBeUndefined();
  });

  it("flags a short gap but keeps it out of the journal", () => {
    const held = tick(desk([gold()]), now, [quote("XAUUSD", 3999.8, 4000.2, now - 21_000)]);
    expect(held.data.positions[0].unmanaged).toBeDefined();
    const back = tick(held.data, now + 2_500, [quote("XAUUSD", 3999.8, 4000.2, now + 2_500)]);
    expect([...notices(held), ...notices(back)]).toEqual([]);
    expect(back.data.positions[0].unmanaged).toBeUndefined();
  });

  it("follows the reason when it changes, without restarting the clock", () => {
    const held = tick(desk([gold()]), now, []);
    const down = advance(markFeedFailure(held.data, "unavailable", now + 2_500), now + 2_500, () => 0.5, TEST_OPERATOR);
    expect(down.data.positions[0].unmanaged).toEqual({ reason: "market-data-unavailable", since: T0, told: false });
  });

  it("still announces the recovery of a position flagged before 04H.1", () => {
    const old = gold({ unmanaged: { reason: "quote-missing", since: T0 - 90_000 } });
    expect(notices(tick(desk([old]), now, [quote("XAUUSD", 4000, 4000.4, now)]))).toHaveLength(1);
  });
});
