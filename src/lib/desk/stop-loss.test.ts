import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Quote } from "../quotes/types";
import { TEST_OPERATOR } from "../sim/admission-fixtures";
import type { SimulatedPosition } from "../types";
import { accountFixture, PROVIDER } from "./a4-fixtures";
import { setAllLoops, syncLoops } from "./loops";
import { advance, applyCommand, applyQuoteSnapshot, seedDeskData } from "./reduce";
import type { DeskCommand, DeskData } from "./types";

/**
 * An open position keeps its protective stop until a valid one replaces it.
 *
 * Reducer-level, with fixed times and invented prices: the same `applyCommand`
 * and `advance` the desk runs, without the Durable Object around them.
 */

const T0 = Date.UTC(2026, 0, 2, 12, 0, 0);
beforeEach(() => void vi.useFakeTimers({ toFake: ["Date"], now: T0 }));
afterEach(() => void vi.useRealTimers());

const gold = (bid: number, at = T0): Quote => ({
  symbol: "XAUUSD", instrument: "XAU_USD", bid, ask: bid + 0.2, mid: bid + 0.1, spread: 0.2, quotedAt: at, tradeable: true,
});
const held = (over: Partial<SimulatedPosition> = {}): SimulatedPosition => ({
  id: "g1", ticket: "G1", accountId: "acc-1", strategyId: "str-1", symbol: "XAUUSD", direction: "long",
  lots: 0.5, initialLots: 0.5, entryPrice: 3750, currentPrice: 3750, markedAt: T0, stopLoss: 3700, takeProfits: [],
  pipSize: 0.1, pipValue: 10, openedAt: new Date(T0 - 60_000).toISOString(), status: "Open",
  orderType: "Market", spreadPoints: 20, slippagePoints: 5, markedToMarket: true, priceBasis: "quote", ...over,
});
const short = { direction: "short", stopLoss: 3800 } as const;

const step = (d: DeskData, bid: number, at = T0) =>
  advance(
    applyQuoteSnapshot(d, {
      quotes: { XAUUSD: gold(bid, at) }, problems: {}, unsupported: [], fetchedAt: at, source: "test",
    }, at),
    at, () => 0.5, TEST_OPERATOR,
  );
function desk(over: Partial<SimulatedPosition> = {}): DeskData {
  const base: DeskData = {
    ...seedDeskData(), providers: [PROVIDER], accounts: [accountFixture("acc-1")],
    strategies: [], assignments: [], overrides: {}, accountLoops: {}, positions: [held(over)],
  };
  return step(setAllLoops(syncLoops(base, T0), "Running", T0), 3750).data;
}
const send = (d: DeskData, command: Record<string, unknown>) =>
  applyCommand(d, command as unknown as DeskCommand, { operatorId: TEST_OPERATOR, now: T0 });
/** As it arrives: through JSON, which is what turns a cleared box into null. */
const edit = (d: DeskData, patch: Record<string, unknown>) =>
  send(d, { type: "modifyPosition", id: "g1", patch: JSON.parse(JSON.stringify(patch)) });
const raw = (d: DeskData, patch: Record<string, unknown>) => send(d, { type: "modifyPosition", id: "g1", patch });

const INVALID: Array<[string, unknown, string]> = [
  ["null, which is what a cleared box becomes", null, "missing"],
  ["an empty string", "", "missing"],
  ["NaN", NaN, "not-finite"],
  ["infinity", Infinity, "not-finite"],
  ["a price written as text", "3710", "not-a-number"],
  ["an object", {}, "not-a-number"],
  ["zero", 0, "not-positive"],
  ["a negative price", -3700, "not-positive"],
];

describe.each([["long", {}], ["short", short]] as const)("a %s position", (_, side) => {
  const wrong = side === short ? 3700 : 3800;
  it.each([...INVALID, ["the profit side of the market", wrong, "wrong-side"] as [string, unknown, string]])(
    "keeps its stop when sent %s",
    (_name, stopLoss, problem) => {
      const d = desk(side);
      const r = raw(d, { stopLoss });
      expect(r.data).toBe(d);
      expect(r.events).toMatchObject([
        { type: "position.stop-rejected", severity: "warning", accountId: "acc-1", details: { ticket: "G1", "condition.problem": problem } },
      ]);
      expect(r.events[0].message).toContain("cannot be removed");
    },
  );

  it("takes a valid new stop", () => {
    const stopLoss = side === short ? 3780 : 3720;
    const r = edit(desk(side), { stopLoss });
    expect(r.data.positions[0].stopLoss).toBe(stopLoss);
    expect(r.events).toMatchObject([{ type: "stop.moved", details: { stopLoss } }]);
  });
});

it("a cleared stop box still leaves the position closing at its stop", () => {
  const d = edit(desk(), { stopLoss: NaN }).data;
  const r = step(d, 3690, T0 + 2_500);
  expect(r.data.positions).toHaveLength(0);
  expect(r.data.closedTrades[0].exitReason).toBe("Stop loss");
});

describe("reducing and closing", () => {
  it("a reduction goes through beside a refused stop, and the stop stays", () => {
    const r = edit(desk(), { stopLoss: null, lots: 0.2 });
    expect(r.data.positions[0]).toMatchObject({ lots: 0.2, stopLoss: 3700 });
    expect(r.events.map((e) => e.type)).toEqual(["position.stop-rejected", "order.closed"]);
    expect(r.events[1].details).toMatchObject({ lots: 0.3, remainingLots: 0.2, simulated: true });
  });

  it("a reduction that names no stop, or the same one, is never refused for it", () => {
    // The market is already past the stop; the reduction is still allowed.
    const d = { ...desk(), positions: [held({ currentPrice: 3690 })] };
    for (const patch of [{ lots: 0.2 }, { lots: 0.2, stopLoss: 3700 }]) {
      const r = edit(d, patch);
      expect(r.data.positions[0]).toMatchObject({ lots: 0.2, stopLoss: 3700 });
      expect(r.events.map((e) => e.type)).toEqual(["order.closed"]);
    }
  });

  it("both refused changes nothing, and says why for each", () => {
    const d = desk();
    const r = edit(d, { stopLoss: null, lots: 0 });
    expect(r.data).toBe(d);
    expect(r.events.map((e) => e.type)).toEqual(["position.size-rejected", "position.stop-rejected"]);
  });

  it("a position can still be closed by hand after a refused stop", () => {
    const r = send(edit(desk(), { stopLoss: null }).data, { type: "closePosition", id: "g1" });
    expect(r.data.positions).toHaveLength(0);
    expect(r.data.closedTrades[0].exitReason).toBe("Manual close");
  });
});

it("a position that has no stop can be reduced, and given one", () => {
  const d = desk({ stopLoss: null });
  expect(edit(d, { lots: 0.2 }).data.positions[0]).toMatchObject({ lots: 0.2, stopLoss: null });
  expect(edit(d, { stopLoss: 3720 }).data.positions[0].stopLoss).toBe(3720);
  expect(edit(d, { stopLoss: 3800 }).data.positions[0].stopLoss).toBeNull();
});

it("an order still waiting is measured from the price it waits for", () => {
  const d = { ...desk(), positions: [held({ status: "Pending", orderType: "Buy Limit", entryPrice: 3720, stopLoss: 3700 })] };
  // Below the market, but above the entry: it would fill already past its stop.
  expect(edit(d, { stopLoss: 3730 }).data.positions[0].stopLoss).toBe(3700);
  expect(edit(d, { stopLoss: null }).data.positions[0].stopLoss).toBe(3700);
  expect(edit(d, { stopLoss: 3710 }).data.positions[0].stopLoss).toBe(3710);
});
