import { describe, expect, it } from "vitest";
import type { RiskRuleSet, SimulatedPosition } from "../types";
import { DEFAULT_RULES } from "../mock/seed";
import { closeAtMarket, runEngine } from "./engine";
import {
  executionBook,
  marketFill,
  modelledQuote,
  pointSize,
  quoteProblem,
  spreadPoints,
  type ExecutableQuote,
} from "./execution";

/** Execution pricing against cases worked by hand. Every price here is invented. */

const NOW = Date.UTC(2026, 0, 2, 12, 0, 0);
const NONE = { version: "test", slippagePoints: 0 };
const FIVE = { version: "test", slippagePoints: 5 }; // 0.05 on gold

const at = (bid: number, ask: number, over: Partial<ExecutableQuote> = {}): ExecutableQuote => ({
  bid, ask, quotedAt: NOW, tradeable: true, basis: "quote", ...over,
});
/** Gold, 40 points wide, around a mid. */
const gold = (m: number) => at(Number((m - 0.2).toFixed(6)), Number((m + 0.2).toFixed(6)));

const RULES: RiskRuleSet = {
  ...DEFAULT_RULES,
  partials: [],
  breakEven: { enabled: false, triggerPips: 0, offsetPips: 0 },
  trailing: { enabled: false, startPips: 0, distancePips: 0 },
  maxHoldingMinutes: 0,
};

/** 0.1 lots of gold: a pip of 0.10 is worth 1.00. */
function opened(long: boolean, quote: ExecutableQuote, assume = NONE, over: Partial<SimulatedPosition> = {}) {
  const fill = marketFill("XAUUSD", quote, long, true, assume);
  return {
    id: "p", ticket: "1", accountId: "acc-1", symbol: "XAUUSD", direction: long ? "long" : "short",
    lots: 0.1, initialLots: 0.1, entryPrice: fill.price, currentPrice: long ? quote.bid : quote.ask,
    stopLoss: null, takeProfits: [], openedAt: new Date(NOW).toISOString(), status: "Open",
    orderType: "Market", strategyId: "s", pipValue: 10, pipSize: 0.1, spreadPoints: 40,
    slippagePoints: assume.slippagePoints, markedToMarket: true, entryFill: fill, priceBasis: "quote", ...over,
  } satisfies SimulatedPosition as SimulatedPosition;
}
const step = (p: SimulatedPosition, quote: ExecutableQuote | undefined, assume = NONE, rules = RULES, walked = false) =>
  runEngine({ positions: [p], book: quote ? { XAUUSD: quote } : {}, rulesFor: () => rules, mayFill: () => null, now: NOW, assume, walked });

describe("which side an order trades on", () => {
  it.each([
    ["long entry", true, true, "ask", 4000.2],
    ["short entry", false, true, "bid", 3999.8],
    ["long exit", true, false, "bid", 3999.8],
    ["short exit", false, false, "ask", 4000.2],
  ] as const)("%s", (_n, long, opening, side, price) => {
    expect(marketFill("XAUUSD", gold(4000), long, opening, NONE)).toMatchObject({ side, price, level: null });
  });

  it("worsens every market order by the slippage, whichever way it goes", () => {
    const f = (long: boolean, opening: boolean) => marketFill("XAUUSD", gold(4000), long, opening, FIVE).price;
    expect([f(true, true), f(false, true), f(true, false), f(false, false)]).toEqual([4000.25, 3999.75, 3999.75, 4000.25]);
  });

  it("keeps what it was worked out from", () => {
    expect(marketFill("XAUUSD", gold(4000), true, true, FIVE)).toEqual({
      model: "test", basis: "quote", side: "ask", bid: 3999.8, ask: 4000.2, quotedAt: NOW,
      level: null, slippagePoints: 5, price: 4000.25,
    });
  });
});

describe("the spread is paid once", () => {
  it.each([["long", true], ["short", false]] as const)("%s, in and out of a still market", (_n, long) => {
    const { trade } = closeAtMarket(opened(long, gold(4000)), gold(4000), "Manual close", NOW, "c", NONE);
    // 40 points is 4 pips at 1.00: one spread, not half and not two.
    expect(trade.pnl).toBe(-4);
    expect(trade.costs).toEqual({ spread: 4, slippage: 0 });
  });

  it("slippage is counted apart from it", () => {
    const { trade } = closeAtMarket(opened(true, gold(4000), FIVE), gold(4000), "Manual close", NOW, "c", FIVE);
    expect(trade.pnl).toBe(-5);
    expect(trade.costs).toEqual({ spread: 4, slippage: 1 });
  });

  it("result plus costs is the move in the mid", () => {
    for (const [long, move] of [[true, 30], [false, -30]] as const) {
      const { trade } = closeAtMarket(opened(long, gold(4000), FIVE), gold(4003), "Manual close", NOW, "c", FIVE);
      expect(trade.pnl + trade.costs!.spread + trade.costs!.slippage).toBeCloseTo(move, 6);
    }
  });

  it("an open position is marked at what closing it would fetch", () => {
    const [p] = step(opened(true, gold(4000)), gold(4001)).positions;
    expect(p.currentPrice).toBe(4000.8);
    const [s] = step(opened(false, gold(4000)), gold(4001)).positions;
    expect(s.currentPrice).toBe(4001.2);
  });
});

describe("stops and targets", () => {
  it("a long is stopped by the bid, a short by the ask, neither by the mid", () => {
    const long = opened(true, gold(4000), NONE, { stopLoss: 3995 });
    expect(step(long, gold(3995.21)).closed).toHaveLength(0);
    expect(step(long, gold(3995.2)).closed[0]).toMatchObject({ exitPrice: 3995, exitReason: "Stop loss" });
    const short = opened(false, gold(4000), NONE, { stopLoss: 4005 });
    expect(step(short, gold(4004.79)).closed).toHaveLength(0);
    expect(step(short, gold(4004.8)).closed[0]).toMatchObject({ exitPrice: 4005, exitReason: "Stop loss" });
  });

  const tp = (price: number) => [{ label: "TP1", price, closePercent: 100, hit: false }];
  it("a target needs the closing side to reach it, and fills at its level without slippage", () => {
    const long = opened(true, gold(4000), NONE, { takeProfits: tp(4005) });
    expect(step(long, gold(4005.1), FIVE).closed).toHaveLength(0);
    expect(step(long, gold(4006), FIVE).closed[0].exitPrice).toBe(4005);
    const short = opened(false, gold(4000), NONE, { takeProfits: tp(3995) });
    expect(step(short, gold(3994.9), FIVE).closed).toHaveLength(0);
    expect(step(short, gold(3994), FIVE).closed[0].exitPrice).toBe(3995);
  });

  it("a stop found crossed fills at the market, with slippage; one walked to fills at its level", () => {
    const long = opened(true, gold(4000), NONE, { stopLoss: 3995 });
    expect(step(long, gold(3990), FIVE).closed[0].exitPrice).toBe(3989.75);
    expect(step(long, gold(3990), FIVE, RULES, true).closed[0].exitPrice).toBe(3994.95);
    const short = opened(false, gold(4000), NONE, { stopLoss: 4005 });
    expect(step(short, gold(4010), FIVE).closed[0].exitPrice).toBe(4010.25);
  });

  it("takes the stop when a stop and a target are both reachable", () => {
    const p = opened(true, gold(4000), NONE, { stopLoss: 4001, takeProfits: tp(3999) });
    expect(step(p, gold(4000)).closed.map((t) => t.exitReason)).toEqual(["Stop loss"]);
  });

  it("puts the quote, the level and both costs in the journal", () => {
    const p = opened(true, gold(4000), FIVE, { stopLoss: 3995 });
    expect(step(p, gold(3990), FIVE).events[0].details).toMatchObject({
      ticket: "1", exit: 3989.75, reason: "Stop loss", "cost.spread": 4, "cost.slippage": 1,
      "fill.model": "test", "fill.basis": "quote", "fill.side": "bid", "fill.bid": 3989.8, "fill.ask": 3990.2,
      "fill.level": 3995, "fill.quoteAgeMs": 0, "fill.assumedSlippagePoints": 5, simulated: true,
    });
  });

  it("a pending order waits for the side it opens on", () => {
    const limit = opened(true, gold(4000), NONE, { status: "Pending", orderType: "Buy Limit", entryPrice: 3999 });
    expect(step(limit, gold(3999)).positions[0].status).toBe("Pending");
    expect(step(limit, gold(3998.8), FIVE).positions[0]).toMatchObject({ status: "Open", entryPrice: 3999, slippagePoints: 0 });
    const stop = opened(true, gold(4000), NONE, { status: "Pending", orderType: "Buy Stop", entryPrice: 4001 });
    expect(step(stop, gold(4002), FIVE).positions[0]).toMatchObject({ status: "Open", entryPrice: 4002.25 });
  });
});

describe("no usable quote, no fill", () => {
  const cases: Array<[string, ExecutableQuote | undefined, string]> = [
    ["nothing", undefined, "quote-missing"],
    ["no bid", at(Number.NaN, 3990), "quote-side-missing"],
    ["no ask", at(3990, Number.NaN), "quote-side-missing"],
    ["crossed", at(3990.2, 3990), "quote-invalid"],
    ["zero", at(0, 3990), "quote-invalid"],
    ["too old", at(3990, 3990.4, { quotedAt: NOW - 20_001 }), "quote-stale"],
    ["undated", at(3990, 3990.4, { quotedAt: null }), "quote-stale"],
    ["from the future", at(3990, 3990.4, { quotedAt: NOW + 20_001 }), "quote-invalid"],
    ["market closed", at(3990, 3990.4, { tradeable: false }), "quote-untradeable"],
    ["modelled, for a position the market priced", modelledQuote("XAUUSD", 3990, 40), "quote-source-mismatch"],
  ];
  it.each(cases)("%s: the stop does not fill and the reason is named", (_n, quote, reason) => {
    const p = opened(true, gold(4000), NONE, { stopLoss: 3995, openedAt: new Date(NOW - 9e6).toISOString() });
    const r = step(p, quote, NONE, { ...RULES, maxHoldingMinutes: 45 });
    expect(r.closed).toHaveLength(0);
    expect(r.positions).toEqual([p]);
    expect(r.held).toEqual([{ id: "p", reason }]);
    expect(r.changed).toBe(false);
  });

  it("accepts a quote exactly at the age limit, and a clock a few seconds out", () => {
    expect(quoteProblem(at(1, 2, { quotedAt: NOW - 20_000 }), NOW)).toBeNull();
    expect(quoteProblem(at(1, 2, { quotedAt: NOW + 3_000 }), NOW)).toBeNull();
  });

  it("a failing feed has an empty book, never the modelled prices", () => {
    const modelled = { XAUUSD: 2418.6 };
    expect(executionBook({ feed: "stale", quotes: {}, modelled })).toEqual({});
    expect(executionBook({ feed: "live", quotes: {}, modelled })).toEqual({});
    expect(executionBook({ feed: "simulated", quotes: {}, modelled }).XAUUSD.basis).toBe("modelled");
  });
});

describe("points", () => {
  it("one tenth of a pip, per symbol", () => {
    expect(["XAUUSD", "EURUSD", "USDJPY", "US30"].map(pointSize).map((x) => Number(x.toFixed(6)))).toEqual([0.01, 0.00001, 0.001, 0.1]);
  });

  it("converts a spread without rounding it under a limit", () => {
    expect(spreadPoints("XAUUSD", 4000, 4000.55)).toBe(55);
    expect(spreadPoints("XAUUSD", 4000, 4000.554)).toBe(55.4);
    expect(spreadPoints("EURUSD", 1.06862, 1.06868)).toBe(6);
    expect(spreadPoints("USDJPY", 161.541, 161.556)).toBe(15);
  });
});
