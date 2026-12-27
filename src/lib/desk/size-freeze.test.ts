import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { QUOTE_STALE_MS, type Quote } from "../quotes/types";
import { TEST_OPERATOR } from "../sim/admission-fixtures";
import type { SimulatedPosition } from "../types";
import { accountFixture, PROVIDER } from "./a4-fixtures";
import { setAllLoops, syncLoops } from "./loops";
import { advance, applyCommand, applyQuoteSnapshot, seedDeskData } from "./reduce";
import type { DeskCommand, DeskData } from "./types";

/**
 * Master 04H.3. While an account holds a position nobody can price, none of its
 * positions may be made larger. One that has a price can still be made smaller.
 * One without cannot: since Master 28 that is a partial close, which needs a price.
 *
 * Reducer-level, with fixed times and invented prices: no Durable Object runs.
 */

const T0 = Date.UTC(2026, 0, 2, 12, 0, 0);
beforeEach(() => void vi.useFakeTimers({ toFake: ["Date"], now: T0 }));
afterEach(() => void vi.useRealTimers());

const quote = (symbol: string, bid: number, spread: number, at: number): Quote => ({
  symbol, instrument: symbol, bid, ask: bid + spread, mid: bid + spread / 2, spread, quotedAt: at, tradeable: true,
});
const gold = (at: number) => quote("XAUUSD", 3750, 0.2, at);
const euro = (at: number) => quote("EURUSD", 1.1, 0.0001, at);
const pound = (at: number) => quote("GBPUSD", 1.1, 0.0001, at);

const euroPosition = (over: Partial<SimulatedPosition> = {}): SimulatedPosition => ({
  id: "e1", ticket: "E1", accountId: "acc-1", strategyId: "str-1", symbol: "EURUSD", direction: "long",
  lots: 0.5, initialLots: 0.5, entryPrice: 1.1, currentPrice: 1.1, markedAt: T0, stopLoss: 1.05, takeProfits: [],
  pipSize: 0.0001, pipValue: 10, openedAt: new Date(T0 - 60_000).toISOString(), status: "Open",
  orderType: "Market", spreadPoints: 10, slippagePoints: 5, markedToMarket: true, priceBasis: "quote", ...over,
});
const goldPosition = (over: Partial<SimulatedPosition> = {}) =>
  euroPosition({ id: "g1", ticket: "G1", symbol: "XAUUSD", entryPrice: 3740, currentPrice: 3745, stopLoss: 3700, pipSize: 0.1, ...over });

function desk(positions: SimulatedPosition[]): DeskData {
  const base: DeskData = {
    ...seedDeskData(), providers: [PROVIDER],
    // A fixed lot has no risk setting, so only what is under test can refuse an edit.
    defaults: { ...seedDeskData().defaults, sizingMode: "fixed-lot" }, accounts: ["acc-1", "acc-2"].map((id) => accountFixture(id)),
    strategies: [], assignments: [], overrides: {}, accountLoops: {}, positions,
  };
  return setAllLoops(syncLoops(base, T0), "Running", T0);
}
const quoted = (d: DeskData, now: number, quotes: Quote[]) =>
  applyQuoteSnapshot(d, {
    quotes: Object.fromEntries(quotes.map((q) => [q.symbol, q])), problems: {}, unsupported: [], fetchedAt: now, source: "test",
  }, now);
const tick = (d: DeskData, now: number, quotes: Quote[]) => {
  vi.setSystemTime(now);
  return advance(quoted(d, now, quotes), now, () => 0.5, TEST_OPERATOR).data;
};
const edit = (d: DeskData, id: string, patch: Record<string, unknown>, extra: Record<string, unknown> = {}) =>
  applyCommand(d, { type: "modifyPosition", id, patch, ...extra } as unknown as DeskCommand, { operatorId: TEST_OPERATOR, now: T0 });
const lotsOf = (d: DeskData) => Object.fromEntries(d.positions.map((p) => [p.id, p.lots]));

/** acc-1 holds a frozen euro and a priced gold; acc-2 holds a priced gold. */
const mixed = () => desk([euroPosition(), goldPosition(), goldPosition({ id: "g2", ticket: "G2", accountId: "acc-2" })]);
const frozenDesk = () => tick(mixed(), T0, [gold(T0)]);

describe("an increase on a frozen account", () => {
  it("is refused on the frozen position itself, naming the account and the symbol", () => {
    const d = frozenDesk();
    const r = edit(d, "e1", { lots: 0.51 });
    expect(r.data.positions).toBe(d.positions);
    expect(r.events).toHaveLength(1);
    expect(r.events[0]).toMatchObject({
      severity: "warning", accountId: "acc-1", symbol: "EURUSD",
      details: { reason: "account-valuation-frozen", "condition.frozenSymbols": "EURUSD", "condition.frozenSince": new Date(T0).toISOString() },
    });
    expect(r.events[0].message).toMatch(/Size increases on Account acc-1 are blocked because the account's valuation is not current.*EURUSD/);
  });

  it("is refused on a position with a good price when another on the account has none", () => {
    const d = frozenDesk();
    expect(d.positions.find((p) => p.id === "g1")?.unmanaged).toBeUndefined();
    const r = edit(d, "g1", { lots: 0.51 });
    expect(lotsOf(r.data)).toEqual({ e1: 0.5, g1: 0.5, g2: 0.5 });
    expect(r.events[0].details).toMatchObject({ ticket: "G1", "condition.frozenSymbols": "EURUSD" });
  });

  it("is refused for a resting order too", () => {
    const d = tick(desk([euroPosition(), goldPosition({ status: "Pending", orderType: "Buy Limit", entryPrice: 3000 })]), T0, [gold(T0)]);
    expect(lotsOf(edit(d, "g1", { lots: 1 }).data).g1).toBe(0.5);
    expect(lotsOf(edit(d, "g1", { lots: 0.1 }).data).g1).toBe(0.1);
  });

  it("is refused once a quote has aged out, before any tick has flagged it", () => {
    const d = tick(mixed(), T0, [gold(T0), euro(T0)]);
    vi.setSystemTime(T0 + QUOTE_STALE_MS);
    expect(lotsOf(edit(d, "g1", { lots: 0.6 }).data).g1).toBe(0.6);

    const late = quoted(d, T0, [gold(T0 + 5_000), euro(T0)]);
    vi.setSystemTime(T0 + QUOTE_STALE_MS + 1);
    expect(late.positions.some((p) => p.unmanaged)).toBe(false);
    const r = edit(late, "g1", { lots: 0.6 });
    expect(r.data.positions).toEqual(late.positions);
    expect(r.events[0].details?.["condition.frozenSymbols"]).toBe("EURUSD");
  });

  it("is refused when the whole feed is down", () => {
    const d = tick(mixed(), T0, [gold(T0), euro(T0)]);
    const down: DeskData = { ...d, feed: { ...d.feed, status: "stale" } };
    expect(edit(down, "g1", { lots: 1 }).events[0].details?.["condition.frozenSymbols"]).toBe("EURUSD, XAUUSD");
  });
});

describe("what a freeze leaves alone", () => {
  it("a reduction on the priced position, but not on the one with nothing to close at", () => {
    const r = edit(frozenDesk(), "g1", { lots: 0.01 });
    expect(lotsOf(r.data).g1).toBe(0.01);
    expect(r.events).toMatchObject([{ type: "order.closed", details: { lots: 0.49, remainingLots: 0.01 } }]);

    const d = frozenDesk();
    const no = edit(d, "e1", { lots: 0.01 });
    expect(no.data).toBe(d);
    expect(no.events).toMatchObject([{ type: "position.size-rejected", symbol: "EURUSD" }]);
  });

  it("the same size, which is what the dialog sends when only the stop moves", () => {
    const r = edit(frozenDesk(), "e1", { stopLoss: 1.06, lots: 0.5 });
    expect(r.data.positions[0]).toMatchObject({ stopLoss: 1.06, lots: 0.5 });
    expect(r.events.map((e) => e.type)).toEqual(["stop.moved"]);
  });

  it("a stop that arrives with a refused size: the stop moves and the size does not", () => {
    const d = frozenDesk();
    const r = edit(d, "g1", { stopLoss: 3710, lots: 0.9 });
    expect(r.data.positions.find((p) => p.id === "g1")).toEqual({ ...d.positions.find((p) => p.id === "g1"), stopLoss: 3710 });
    expect(r.events.map((e) => [e.type, e.details?.lots])).toEqual([["connection.error", undefined], ["stop.moved", undefined]]);
    // Said once. The stop still moves the next time, without the line.
    const again = edit(r.data, "g1", { stopLoss: 3720, lots: 0.9 });
    expect(again.data.positions.find((p) => p.id === "g1")).toMatchObject({ stopLoss: 3720, lots: 0.5 });
    expect(again.events.map((e) => e.type)).toEqual(["stop.moved"]);
  });

  it("another account, which can still increase and is not touched by a refusal", () => {
    const d = frozenDesk();
    const ok = edit(d, "g2", { lots: 0.9 });
    expect(lotsOf(ok.data)).toEqual({ e1: 0.5, g1: 0.5, g2: 0.9 });
    const no = edit(d, "g1", { lots: 0.9 });
    expect(no.data.accountLoops?.["acc-2"]).toBe(d.accountLoops?.["acc-2"]);
  });
});

describe("an account that is not frozen", () => {
  it("can increase as before", () => {
    const d = tick(mixed(), T0, [gold(T0), euro(T0)]);
    const r = edit(d, "g1", { lots: 0.9 });
    expect(lotsOf(r.data).g1).toBe(0.9);
    expect(r.events).toMatchObject([{ type: "stop.moved", details: { lots: 0.9 } }]);
  });

  it("is not frozen by a resting order that has no price", () => {
    const d = tick(desk([euroPosition({ status: "Pending", orderType: "Buy Limit" }), goldPosition()]), T0, [gold(T0)]);
    expect(lotsOf(edit(d, "g1", { lots: 0.9 }).data).g1).toBe(0.9);
  });
});

describe("recovery", () => {
  it("waits for every open position on the account, then allows it with nobody lifting anything", () => {
    const d = desk([euroPosition(), euroPosition({ id: "x1", ticket: "X1", symbol: "GBPUSD" }), goldPosition()]);
    const none = tick(d, T0, [gold(T0)]);
    const half = tick(none, T0 + 2_500, [gold(T0 + 2_500), euro(T0 + 2_500)]);
    const r = edit(half, "g1", { lots: 0.9 });
    expect(lotsOf(r.data).g1).toBe(0.5);
    expect(r.events[0].details?.["condition.frozenSymbols"]).toBe("GBPUSD");
    const at = T0 + 5_000;
    expect(lotsOf(edit(tick(r.data, at, [gold(at), euro(at), pound(at)]), "g1", { lots: 0.9 }).data).g1).toBe(0.9);
  });
});

describe("a crafted command", () => {
  it("cannot clear the freeze or claim a current valuation", () => {
    const d = frozenDesk();
    const claims = {
      unmanaged: null, markedAt: T0 + 1e9, priceBasis: "modelled", status: "Pending", accountId: "acc-2",
      currentPrice: 1.2, frozen: false, sizeRefusalTold: "x",
    };
    const r = edit(d, "e1", { lots: 5, ...claims }, { ...claims, now: 0, feed: { status: "simulated" }, positions: [] });
    expect(r.data.positions).toBe(d.positions);
    // The same claims sent alone, then the increase.
    const cleared = edit(d, "e1", claims).data;
    expect(cleared.positions).toEqual(d.positions);
    expect(lotsOf(edit(cleared, "e1", { lots: 5 }).data).e1).toBe(0.5);
  });

  it("cannot pass off something else as a reduction", () => {
    const d = frozenDesk();
    for (const lots of [-5, "0.1", "abc", null, {}, [0.1], Number.NaN, Number.POSITIVE_INFINITY, true]) {
      expect(lotsOf(edit(d, "e1", { lots }).data).e1).toBe(0.5);
    }
    // Nor against a size that was already nonsense when the freeze began.
    const odd: DeskData = { ...d, positions: d.positions.map((p) => (p.id === "e1" ? { ...p, lots: "abc" as unknown as number } : p)) };
    expect(lotsOf(edit(odd, "e1", { lots: 5 }).data).e1).toBe("abc");
  });

  it("cannot climb back after a reduction", () => {
    const less = edit(frozenDesk(), "g1", { lots: 0.1 }).data;
    expect(lotsOf(edit(less, "g1", { lots: 0.5 }).data).g1).toBe(0.1);
  });

  it("does nothing for a position the desk does not hold", () => {
    const d = frozenDesk();
    expect(edit(d, "nope", { lots: 5 })).toEqual({ data: d, events: [] });
  });
});

describe("the journal", () => {
  it("says it once per freeze, and again when the symbols change or a new freeze starts", () => {
    const seen: unknown[] = [];
    let d = frozenDesk();
    const attempt = () => {
      const r = edit(d, "g1", { lots: 0.9 });
      d = r.data;
      seen.push(...r.events.map((e) => [Date.now() - T0, e.details?.["condition.frozenSymbols"]]));
    };
    for (let i = 0; i < 20; i += 1) {
      d = tick(d, T0 + i * 2_500, [gold(T0 + i * 2_500)]);
      attempt();
      attempt();
    }
    expect(seen).toEqual([[0, "EURUSD"]]);

    d = { ...d, positions: [...d.positions, euroPosition({ id: "x1", symbol: "GBPUSD" })] };
    attempt();
    attempt();
    expect(seen).toHaveLength(2);
    expect(seen[1]).toEqual([47_500, "EURUSD, GBPUSD"]);

    d = tick(d, T0 + 60_000, [gold(T0 + 60_000), euro(T0 + 60_000), pound(T0 + 60_000)]);
    d = tick(d, T0 + 62_500, [gold(T0 + 62_500), pound(T0 + 62_500)]);
    attempt();
    attempt();
    expect(seen.slice(2)).toEqual([[62_500, "EURUSD"]]);
    // The same symbol again, straight after recovering.
    d = tick(d, T0 + 65_000, [gold(T0 + 65_000), euro(T0 + 65_000), pound(T0 + 65_000)]);
    d = tick(d, T0 + 67_500, [gold(T0 + 67_500), pound(T0 + 67_500)]);
    attempt();
    attempt();
    expect(seen.slice(3)).toEqual([[67_500, "EURUSD"]]);
    expect(lotsOf(d).g1).toBe(0.5);
  });

  it("each account is told about its own freeze", () => {
    const d = tick(desk([euroPosition(), euroPosition({ id: "e2", ticket: "E2", accountId: "acc-2" })]), T0, [gold(T0)]);
    const one = edit(d, "e1", { lots: 1 });
    const two = edit(one.data, "e2", { lots: 1 });
    expect([...one.events, ...two.events].map((e) => e.accountId)).toEqual(["acc-1", "acc-2"]);
  });
});
