import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { SimulatedPosition } from "../types";
import { TEST_OPERATOR } from "../sim/admission-fixtures";
import { marketFill } from "../sim/execution";
import { accountFixture, PROVIDER, strategyFixture } from "./a4-fixtures";
import { setAllLoops, syncLoops } from "./loops";
import { advance, applyCommand, seedDeskData } from "./reduce";
import type { DeskData } from "./types";

/**
 * What the desk does with open positions when its market data fails.
 * The reducer runs for real. The feed is a fixture and no Durable Object is
 * involved.
 */

const NOW = Date.UTC(2026, 11, 21, 18, 0, 0);
beforeEach(() => void vi.useFakeTimers({ toFake: ["Date"], now: NOW }));
afterEach(() => void vi.useRealTimers());

const quote = (symbol: string, bid: number, ask: number, at: number) => ({
  symbol, instrument: symbol, bid, ask, mid: (bid + ask) / 2, spread: ask - bid, quotedAt: at, tradeable: true,
});
const position = (over: Partial<SimulatedPosition> = {}): SimulatedPosition => ({
  id: "g1", ticket: "G1", accountId: "acc-1", strategyId: "str-1", symbol: "XAUUSD", direction: "long",
  lots: 0.1, initialLots: 0.1, entryPrice: 4000.2, currentPrice: 3999.8, stopLoss: 3995, takeProfits: [],
  pipSize: 0.1, pipValue: 10, openedAt: new Date(NOW - 1_000).toISOString(), status: "Open", orderType: "Market",
  spreadPoints: 40, slippagePoints: 0, markedToMarket: true, priceBasis: "quote", markedAt: NOW, ...over,
});
const euro = position({
  id: "e1", ticket: "E1", accountId: "acc-2", symbol: "EURUSD", entryPrice: 1.1, currentPrice: 1.1,
  stopLoss: 1.095, pipSize: 0.0001,
});

type Quotes = DeskData["feed"]["quotes"];
const feed = (quotes: Quotes, over: Partial<DeskData["feed"]> = {}): DeskData["feed"] => ({
  status: "live", source: "test", fetchedAt: NOW, unsupported: [], failure: null, quotes, ...over,
});
function desk(positions: SimulatedPosition[], f: DeskData["feed"]): DeskData {
  const accounts = [accountFixture("acc-1"), accountFixture("acc-2")];
  const base: DeskData = {
    ...seedDeskData(), providers: [PROVIDER], accounts, overrides: {}, accountLoops: {},
    strategies: [strategyFixture({ accountIds: ["acc-1", "acc-2"] })], positions, feed: f,
  };
  return setAllLoops(syncLoops(base, NOW), "Running", NOW);
}
const CTX = { operatorId: TEST_OPERATOR, now: NOW };
const tick = (d: DeskData, now = NOW) => advance(d, now, () => 0.5, TEST_OPERATOR);
const notices = (r: ReturnType<typeof tick>) => r.events.filter((e) => e.type === "connection.error");

describe("a data failure does not abandon open positions", () => {
  it("one symbol losing its price leaves the other account's stop working", () => {
    const d = desk([position(), euro], feed(
      { EURUSD: quote("EURUSD", 1.0948, 1.0949, NOW) },
      { problems: { XAUUSD: "quote-side-missing" } },
    ));
    const r = tick(d);
    expect(r.data.closedTrades.map((t) => [t.ticket, t.accountId, t.exitPrice])).toEqual([["E1", "acc-2", 1.0948 - 0.00005]]);
    expect(r.data.positions.map((p) => p.id)).toEqual(["g1"]);
  });

  it("holds through an outage, then applies the stop at the first real price", () => {
    const down = desk([position()], feed({ XAUUSD: quote("XAUUSD", 3999.8, 4000.2, NOW) }, { status: "stale", failure: "unavailable" }));
    const held = tick(down, NOW + 10_000);
    expect(held.data.positions).toHaveLength(1);
    expect(held.data.closedTrades).toHaveLength(0);

    const later = NOW + 40_000;
    const back = { ...held.data, feed: feed({ XAUUSD: quote("XAUUSD", 3980, 3980.4, later) }, { fetchedAt: later }) };
    const r = tick(back, later);
    // Where the market was found, not the 3995 it passed unseen.
    expect(r.data.closedTrades[0]).toMatchObject({ exitPrice: 3979.95, exitReason: "Stop loss" });
  });

  it("tells the journal once when a position goes unwatched, and once when it is watched again", () => {
    let d = desk([position(), euro], feed({ XAUUSD: quote("XAUUSD", 3999.8, 4000.2, NOW), EURUSD: quote("EURUSD", 1.1, 1.1001, NOW) }, { status: "stale", failure: "rate-limited" }));
    const count = (at: number) => {
      const r = tick(d, at);
      d = r.data;
      return notices(r).map((e) => [e.accountId, e.severity, e.details?.reason ?? null]);
    };
    expect(count(NOW + 60_000)).toEqual([]);
    expect(count(NOW + 60_001)).toEqual([
      ["acc-1", "warning", "market-data-unavailable"],
      ["acc-2", "warning", "market-data-unavailable"],
    ]);
    expect(count(NOW + 120_000)).toEqual([]);
    const at = NOW + 130_000;
    d = { ...d, feed: feed({ XAUUSD: quote("XAUUSD", 3999.8, 4000.2, at), EURUSD: quote("EURUSD", 1.1, 1.1001, at) }, { fetchedAt: at }) };
    expect(count(at)).toEqual([["acc-1", "info", null], ["acc-2", "info", null]]);
    expect(d.positions.every((p) => p.unmanaged === undefined)).toBe(true);
    expect(count(at + 1_000)).toEqual([]);
  });

  it("never fills a market-priced position on modelled prices", () => {
    const d = desk([position({ stopLoss: 3995 })], { ...seedDeskData().feed, status: "simulated" });
    const r = tick({ ...d, simPrices: { ...d.simPrices, XAUUSD: 2400 } });
    expect(r.data.closedTrades).toHaveLength(0);
    expect(r.data.positions[0]).toMatchObject({ stopLoss: 3995, currentPrice: 3999.8 });
  });
});

describe("closing by hand", () => {
  it("fills at the closing side and records how", () => {
    const d = desk([position()], feed({ XAUUSD: quote("XAUUSD", 4003, 4003.4, NOW) }));
    const r = applyCommand(d, { type: "closePosition", id: "g1" }, CTX);
    expect(r.data.closedTrades[0]).toMatchObject({ exitPrice: 4002.95, exitReason: "Manual close" });
    expect(r.events[0].details).toMatchObject({ "fill.side": "bid", "fill.bid": 4003, "fill.ask": 4003.4 });
  });

  it("without a usable quote it closes nothing, books nothing and says why", () => {
    const d = desk([position()], feed({}, { status: "stale", failure: "unavailable" }));
    for (const command of [{ type: "closePosition", id: "g1" }, { type: "closeAllPositions" }] as const) {
      const r = applyCommand(d, command, CTX);
      expect(r.data.positions).toHaveLength(1);
      expect(r.data.closedTrades).toHaveLength(0);
      expect(r.events.length).toBeGreaterThan(0);
      expect(r.events[0].severity).not.toBe("success");
    }
  });
});

describe("what a position is worth while open", () => {
  it("is the side it would close on, for each direction", () => {
    const q = quote("XAUUSD", 4001, 4001.4, NOW);
    const short = position({ id: "s", direction: "short", accountId: "acc-2", entryPrice: 3999.8, stopLoss: 4010 });
    const r = tick(desk([position(), short], feed({ XAUUSD: q })));
    expect(r.data.positions.map((p) => p.currentPrice)).toEqual([4001, 4001.4]);
    const exit = marketFill("XAUUSD", { ...q, basis: "quote" }, true, false, { version: "t", slippagePoints: 0 });
    expect(r.data.positions[0].currentPrice).toBe(exit.price);
  });
});
