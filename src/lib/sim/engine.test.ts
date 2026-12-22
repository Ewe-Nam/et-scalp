import { describe, expect, it } from "vitest";
import { runEngine } from "./engine";
import type { RiskRuleSet, SimulatedPosition } from "../types";

/**
 * The order lifecycle, pinned.
 *
 * Every case here was verified by hand in a browser console while the engine
 * was being written, and every one of those verifications disappeared when the
 * tab closed. That is the gap this file closes: the engine produces the money
 * figures the whole desk shows, and a reversed comparison in it would not
 * announce itself - the desk would keep printing confident, wrong numbers.
 *
 * The engine is a pure function of prices, positions and rules, so none of this
 * needs a store, a clock or a feed.
 */

const NOW = Date.UTC(2026, 0, 2, 12, 0, 0);

/** Rules with every behaviour off, so each test switches on only what it tests. */
const QUIET_RULES: RiskRuleSet = {
  sizingMode: "fixed-lot",
  riskPerTrade: 1,
  baseLotSize: 1,
  positionsPerSetup: 1,
  maxOpenSetups: 10,
  maxOpenPositions: 10,
  maxAccountExposurePct: 0,
  stopLossPips: 35,
  takeProfitPips: 70,
  partials: [],
  breakEven: { enabled: false, triggerPips: 0, offsetPips: 0 },
  trailing: { enabled: false, startPips: 0, distancePips: 0 },
  lockInProfit: false,
  maxHoldingMinutes: 0,
  dailyLossLimit: 0,
  maxDrawdownPct: 0,
  maxConsecutiveLosses: 0,
  maxSpreadPoints: 0,
  maxSlippagePoints: 0,
  minHoldingSeconds: 0,
  maxTradesPerHour: 0,
  maxOrdersPerMinute: 0,
  maxConcurrentExposurePct: 0,
};

/** A long EURUSD position: entry 1.1000, pip 0.0001, $10 a pip a lot. */
function position(over: Partial<SimulatedPosition> = {}): SimulatedPosition {
  return {
    id: "pos-1",
    ticket: "48300001",
    accountId: "acc-1",
    symbol: "EURUSD",
    direction: "long",
    lots: 1,
    initialLots: 1,
    entryPrice: 1.1,
    currentPrice: 1.1,
    stopLoss: null,
    stopSource: "initial",
    takeProfits: [],
    openedAt: new Date(NOW - 60_000).toISOString(),
    status: "Open",
    orderType: "Market",
    strategyId: "str-1",
    pipValue: 10,
    pipSize: 0.0001,
    spreadPoints: 8,
    slippagePoints: 0,
    markedToMarket: true,
    ...over,
  };
}

/** One number is a market with no spread. Slippage is off, so levels are exact. */
const run = (positions: SimulatedPosition[], prices: Record<string, number>, rules = QUIET_RULES) =>
  runEngine({
    positions,
    book: Object.fromEntries(
      Object.entries(prices).map(([s, p]) => [
        s, { bid: p, ask: p, quotedAt: NOW, tradeable: true, basis: "quote" as const },
      ]),
    ),
    rulesFor: () => rules,
    mayFill: () => null,
    now: NOW,
    assume: { version: "test", slippagePoints: 0 },
  });

describe("stop loss", () => {
  it("closes a long when price falls past the stop, and fills where the market is", () => {
    // Price gapped past the stop. Until Master 04H this filled at the stop.
    const result = run([position({ stopLoss: 1.095 })], { EURUSD: 1.094 });

    expect(result.positions).toHaveLength(0);
    expect(result.closed).toHaveLength(1);
    expect(result.closed[0].exitPrice).toBe(1.094);
    expect(result.closed[0].exitReason).toBe("Stop loss");
    // 60 pips x $10 x 1 lot, lost.
    expect(result.closed[0].pnl).toBe(-600);
  });

  it("does NOT close a long when price rises past the stop level", () => {
    // The direction of the comparison is the whole test. A long's stop sits
    // below it; price reaching that number from above is a profit, not a stop.
    const result = run([position({ stopLoss: 1.095 })], { EURUSD: 1.102 });

    expect(result.closed).toHaveLength(0);
    expect(result.positions).toHaveLength(1);
  });

  it("closes a short when price RISES to the stop", () => {
    const short = position({ direction: "short", stopLoss: 1.105 });
    const result = run([short], { EURUSD: 1.106 });

    expect(result.closed).toHaveLength(1);
    expect(result.closed[0].exitPrice).toBe(1.106);
    expect(result.closed[0].pnl).toBe(-600);
  });

  it("reports R against the stop the position carried", () => {
    const result = run([position({ stopLoss: 1.0965 })], { EURUSD: 1.0965 });
    expect(result.closed[0].rMultiple).toBe(-1);
  });

  it("keeps reporting R against the opening stop once the stop has moved", () => {
    // Risked 35 pips, trailed to +20, closed there: 20 / 35, not 20 / 20.
    const trailed = position({ initialStop: 1.0965, stopLoss: 1.102, stopSource: "trailing" });
    expect(run([trailed], { EURUSD: 1.102 }).closed[0].rMultiple).toBe(0.57);
  });

  it("reports no R for a position that opened without a stop and was given one", () => {
    const given = position({ initialStop: null, stopLoss: 1.0965 });
    expect(run([given], { EURUSD: 1.0965 }).closed[0].rMultiple).toBe(0);
  });

  it("carries the rules that opened a position onto its closed trade", () => {
    const rules = { kind: "breakout" as const, parameters: "test-1", configFingerprint: "abc" };
    expect(run([position({ rules, stopLoss: 1.0965 })], { EURUSD: 1.0965 }).closed[0].rules).toEqual(rules);
    expect(run([position({ stopLoss: 1.0965 })], { EURUSD: 1.0965 }).closed[0]).not.toHaveProperty("rules");
  });

  it("reports R as 0 rather than inventing a denominator with no stop", () => {
    const held = position({
      stopLoss: null,
      takeProfits: [{ label: "TP1", price: 1.101, closePercent: 100, hit: false }],
    });
    const result = run([held], { EURUSD: 1.101 });

    expect(result.closed[0].rMultiple).toBe(0);
  });

  it("names a trailed stop as its own exit, not the original's", () => {
    const trailed = position({ stopLoss: 1.0995, stopSource: "trailing" });
    const result = run([trailed], { EURUSD: 1.0995 });

    expect(result.closed[0].exitReason).toBe("Trailing stop");
  });
});

describe("take-profit ladder", () => {
  const ladder = [
    { label: "TP1", price: 1.1005, closePercent: 50, hit: false },
    { label: "TP2", price: 1.101, closePercent: 30, hit: false },
    { label: "TP3", price: 1.1015, closePercent: 20, hit: false },
  ];

  it("takes TP1's share and leaves the position partially closed", () => {
    const result = run([position({ takeProfits: ladder })], { EURUSD: 1.1005 });

    expect(result.closed).toHaveLength(1);
    expect(result.closed[0].lots).toBe(0.5);
    expect(result.closed[0].pnl).toBe(25); // 5 pips x $10 x 0.5
    expect(result.positions[0].lots).toBe(0.5);
    expect(result.positions[0].status).toBe("Partially Closed");
    expect(result.positions[0].takeProfits[0].hit).toBe(true);
  });

  it("closes the position exactly once when price gaps through every target", () => {
    const result = run([position({ takeProfits: ladder })], { EURUSD: 1.102 });

    // Shares are of the OPENING size, so 50 + 30 + 20 closes 1.00 lot - not
    // a cut of a shrinking remainder, which never quite finishes.
    expect(result.closed.map((t) => t.lots)).toEqual([0.5, 0.3, 0.2]);
    expect(result.closed.reduce((s, t) => s + t.lots, 0)).toBe(1);
    expect(result.positions).toHaveLength(0);
  });

  it("fills each target at its own level, not at the price that tripped them", () => {
    const result = run([position({ takeProfits: ladder })], { EURUSD: 1.102 });
    expect(result.closed.map((t) => t.exitPrice)).toEqual([1.1005, 1.101, 1.1015]);
  });

  it("does not re-take a target already hit", () => {
    const hitAlready = position({
      lots: 0.5,
      takeProfits: [{ ...ladder[0], hit: true }, ladder[1], ladder[2]],
    });
    const result = run([hitAlready], { EURUSD: 1.1005 });

    expect(result.closed).toHaveLength(0);
  });

  it("takes the loss where a dragged stop and a target are both reachable", () => {
    // A step cannot see within itself. With no evidence about which came
    // first, it must not assume the kind half of the ambiguity.
    const both = position({ stopLoss: 1.1006, takeProfits: ladder });
    const result = run([both], { EURUSD: 1.1005 });

    expect(result.closed).toHaveLength(1);
    expect(result.closed[0].exitReason).toBe("Stop loss");
  });
});

describe("pending orders", () => {
  it("holds a Buy Limit until price comes back down to it", () => {
    const pending = position({ status: "Pending", orderType: "Buy Limit", entryPrice: 1.0995 });

    expect(run([pending], { EURUSD: 1.1 }).positions[0].status).toBe("Pending");
    expect(run([pending], { EURUSD: 1.0994 }).positions[0].status).toBe("Open");
  });

  it("holds a Buy Stop until price runs up through it", () => {
    const pending = position({ status: "Pending", orderType: "Buy Stop", entryPrice: 1.1005 });

    expect(run([pending], { EURUSD: 1.1 }).positions[0].status).toBe("Pending");
    expect(run([pending], { EURUSD: 1.1006 }).positions[0].status).toBe("Open");
  });

  it("stamps the fill time, so the holding clock starts at the fill", () => {
    const pending = position({ status: "Pending", orderType: "Buy Limit", entryPrice: 1.0995 });
    const filled = run([pending], { EURUSD: 1.0995 }).positions[0];

    expect(filled.openedAt).toBe(new Date(NOW).toISOString());
  });
});

describe("stop management", () => {
  it("moves the stop to break-even once the trigger is cleared, and not before", () => {
    const rules: RiskRuleSet = {
      ...QUIET_RULES,
      breakEven: { enabled: true, triggerPips: 20, offsetPips: 2 },
    };
    const p = position({ stopLoss: 1.0965 });

    expect(run([p], { EURUSD: 1.1019 }, rules).positions[0].stopLoss).toBe(1.0965);

    const moved = run([p], { EURUSD: 1.102 }, rules).positions[0];
    expect(moved.stopLoss).toBe(1.1002);
    expect(moved.stopSource).toBe("break-even");
  });

  it("never lets break-even widen a stop trailing has already tightened", () => {
    const rules: RiskRuleSet = {
      ...QUIET_RULES,
      breakEven: { enabled: true, triggerPips: 20, offsetPips: 2 },
    };
    const tightened = position({ stopLoss: 1.1008, stopSource: "trailing" });
    const after = run([tightened], { EURUSD: 1.102 }, rules).positions[0];

    expect(after.stopLoss).toBe(1.1008);
  });

  it("trails behind price once the start distance is cleared", () => {
    const rules: RiskRuleSet = {
      ...QUIET_RULES,
      trailing: { enabled: true, startPips: 35, distancePips: 18 },
    };
    const p = position({ stopLoss: 1.0965 });

    expect(run([p], { EURUSD: 1.1034 }, rules).positions[0].stopLoss).toBe(1.0965);

    const trailed = run([p], { EURUSD: 1.1035 }, rules).positions[0];
    expect(trailed.stopLoss).toBeCloseTo(1.1017, 6);
    expect(trailed.stopSource).toBe("trailing");
  });

  it("moves the stop for the NEXT step, never closing on the level it just set", () => {
    // A stop may not jump to a level price has already passed and take the
    // exit in the same step; the position survives to be stopped later.
    const rules: RiskRuleSet = {
      ...QUIET_RULES,
      trailing: { enabled: true, startPips: 35, distancePips: 18 },
    };
    const result = run([position({ stopLoss: 1.0965 })], { EURUSD: 1.1035 }, rules);

    expect(result.closed).toHaveLength(0);
    expect(result.positions).toHaveLength(1);
  });
});

describe("holding time", () => {
  it("closes at the holding cap, at the current price", () => {
    const rules: RiskRuleSet = { ...QUIET_RULES, maxHoldingMinutes: 45 };
    const old = position({ openedAt: new Date(NOW - 46 * 60_000).toISOString() });
    const result = run([old], { EURUSD: 1.1007 }, rules);

    expect(result.closed[0].exitReason).toBe("Time stop");
    expect(result.closed[0].exitPrice).toBe(1.1007);
    expect(result.closed[0].pnl).toBe(70);
  });

  it("leaves a position alone before the cap", () => {
    const rules: RiskRuleSet = { ...QUIET_RULES, maxHoldingMinutes: 45 };
    const young = position({ openedAt: new Date(NOW - 44 * 60_000).toISOString() });

    expect(run([young], { EURUSD: 1.1007 }, rules).closed).toHaveLength(0);
  });

  it("does not evict a pending order on the holding clock", () => {
    const rules: RiskRuleSet = { ...QUIET_RULES, maxHoldingMinutes: 45 };
    const stale = position({
      status: "Pending",
      orderType: "Buy Limit",
      entryPrice: 1.0995,
      openedAt: new Date(NOW - 90 * 60_000).toISOString(),
    });
    const result = run([stale], { EURUSD: 1.1 }, rules);

    expect(result.closed).toHaveLength(0);
    expect(result.positions[0].status).toBe("Pending");
  });
});

describe("symbols the feed cannot price", () => {
  it("leaves an unpriced position exactly as it was", () => {
    const gold = position({ symbol: "XAUUSD", stopLoss: 1.095 });
    const result = run([gold], {});

    expect(result.positions[0]).toEqual(gold);
    expect(result.closed).toHaveLength(0);
    expect(result.changed).toBe(false);
  });

  it("does not advance a position on a NaN price", () => {
    const result = run([position({ stopLoss: 1.095 })], { EURUSD: Number.NaN });

    expect(result.closed).toHaveLength(0);
    expect(result.positions[0].currentPrice).toBe(1.1);
  });

  it("advances the priced ones and holds the rest, in one call", () => {
    const result = run([position(), position({ id: "pos-2", symbol: "XAUUSD" })], {
      EURUSD: 1.1007,
    });

    expect(result.positions[0].currentPrice).toBe(1.1007);
    expect(result.positions[1].currentPrice).toBe(1.1);
    expect(result.changed).toBe(true);
  });
});

describe("change reporting", () => {
  it("reports no change when nothing moved, so the caller can skip the write", () => {
    expect(run([position()], { EURUSD: 1.1 }).changed).toBe(false);
  });

  it("reports a change when a price moved", () => {
    expect(run([position()], { EURUSD: 1.1001 }).changed).toBe(true);
  });
});
