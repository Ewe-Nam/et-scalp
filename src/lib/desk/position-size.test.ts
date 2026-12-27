import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { computeMetrics } from "../metrics";
import type { Quote } from "../quotes/types";
import { TEST_OPERATOR } from "../sim/admission-fixtures";
import type { SimulatedPosition } from "../types";
import { accountFixture, PROVIDER } from "./a4-fixtures";
import { setAllLoops, syncLoops } from "./loops";
import { positionSizeProblem } from "./position-size";
import { advance, applyCommand, applyQuoteSnapshot, seedDeskData } from "./reduce";
import type { DeskCommand, DeskData } from "./types";

/**
 * Master 04H.4. A size the desk is asked for must be a number of at least 0.01,
 * whether or not the account is frozen.
 *
 * Reducer-level, with fixed times and invented prices: no Durable Object runs.
 */

const T0 = Date.UTC(2026, 0, 2, 12, 0, 0);
beforeEach(() => void vi.useFakeTimers({ toFake: ["Date"], now: T0 }));
afterEach(() => void vi.useRealTimers());

const quote = (symbol: string, bid: number, spread: number): Quote => ({
  symbol, instrument: symbol, bid, ask: bid + spread, mid: bid + spread / 2, spread, quotedAt: T0, tradeable: true,
});
const gold = quote("XAUUSD", 3750, 0.2);
const euro = quote("EURUSD", 1.1, 0.0001);

const held = (id: string, accountId: string, over: Partial<SimulatedPosition> = {}): SimulatedPosition => ({
  id, ticket: id.toUpperCase(), accountId, strategyId: "str-1", symbol: "XAUUSD", direction: "long",
  lots: 0.5, initialLots: 0.5, entryPrice: 3740, currentPrice: 3745, markedAt: T0, stopLoss: 3700, takeProfits: [],
  pipSize: 0.1, pipValue: 10, openedAt: new Date(T0 - 60_000).toISOString(), status: "Open",
  orderType: "Market", spreadPoints: 20, slippagePoints: 5, markedToMarket: true, priceBasis: "quote", ...over,
});

/** acc-1 holds a gold and a euro, acc-2 a gold. Without a euro quote acc-1 is frozen. */
function desk(quotes: Quote[]): DeskData {
  const base: DeskData = {
    ...seedDeskData(), providers: [PROVIDER],
    // A fixed lot has no risk setting, so only what is under test can refuse an edit.
    defaults: { ...seedDeskData().defaults, sizingMode: "fixed-lot" }, accounts: ["acc-1", "acc-2"].map((id) => accountFixture(id)),
    strategies: [], assignments: [], overrides: {}, accountLoops: {},
    positions: [
      held("g1", "acc-1"),
      held("e1", "acc-1", { symbol: "EURUSD", entryPrice: 1.1, currentPrice: 1.1, stopLoss: 1.05, pipSize: 0.0001 }),
      held("g2", "acc-2"),
    ],
  };
  const d = applyQuoteSnapshot(setAllLoops(syncLoops(base, T0), "Running", T0), {
    quotes: Object.fromEntries(quotes.map((q) => [q.symbol, q])), problems: {}, unsupported: [], fetchedAt: T0, source: "test",
  }, T0);
  return advance(d, T0, () => 0.5, TEST_OPERATOR).data;
}
const priced = () => desk([gold, euro]);
const frozen = () => desk([gold]);
const edit = (d: DeskData, id: string, patch: Record<string, unknown>) =>
  applyCommand(d, { type: "modifyPosition", id, patch } as unknown as DeskCommand, { operatorId: TEST_OPERATOR, now: T0 });
const at = (d: DeskData, id: string) => d.positions.find((p) => p.id === id)!;

const INVALID: Array<[string, unknown, string]> = [
  ["an empty string", "", "missing"],
  ["null", null, "missing"],
  ["an explicit undefined", undefined, "missing"],
  ["whitespace", "   ", "not-a-number"],
  ["text", "abc", "not-a-number"],
  ["a number written as text", "0.25", "not-a-number"],
  ["true", true, "not-a-number"],
  ["an array", [0.25], "not-a-number"],
  ["an object", { valueOf: () => 0.25 }, "not-a-number"],
  ["NaN", Number.NaN, "not-finite"],
  ["infinity", Number.POSITIVE_INFINITY, "not-finite"],
  ["negative infinity", Number.NEGATIVE_INFINITY, "not-finite"],
  ["zero", 0, "below-minimum"],
  ["negative zero", -0, "below-minimum"],
  ["a negative size", -0.5, "below-minimum"],
  ["just under the minimum", 0.0099, "below-minimum"],
];

describe("a valid size", () => {
  it.each([0.01, 0.25, 0.5, 0.505, 3, 250])("%d is stored as sent", (lots) => {
    const r = edit(priced(), "g1", { lots });
    expect(at(r.data, "g1").lots).toBe(lots);
    // Less is a partial close, and says what is left. More is a change to the position.
    expect(r.events).toMatchObject([
      lots < 0.5 ? { type: "order.closed", details: { remainingLots: lots } } : { type: "stop.moved", details: { lots } },
    ]);
    expect(positionSizeProblem(lots)).toBeNull();
  });
});

describe.each([["with every quote current", priced], ["during a freeze", frozen]])("an invalid size, %s", (_, build) => {
  it.each(INVALID)("%s is refused with a reason and changes nothing", (_name, lots, problem) => {
    const d = build();
    const before = structuredClone(d);
    const r = edit(d, "g1", { lots });
    expect(r.data).toBe(d);
    expect(d).toEqual(before);
    expect(r.events).toHaveLength(1);
    expect(r.events[0]).toMatchObject({
      type: "position.size-rejected", severity: "warning", accountId: "acc-1", symbol: "XAUUSD",
      details: { ticket: "G1", reason: "position-size-invalid", "condition.problem": problem, "condition.minimumLots": 0.01 },
    });
    expect(r.events[0].message).toContain("must be a number of at least 0.01 lots");
  });

  it.each(INVALID)("%s does not stop the stop it came with", (_name, lots) => {
    const d = build();
    const r = edit(d, "g1", { stopLoss: 3710, lots });
    expect(at(r.data, "g1")).toEqual({ ...at(d, "g1"), stopLoss: 3710 });
    expect(at(r.data, "e1")).toBe(at(d, "e1"));
    expect(at(r.data, "g2")).toBe(at(d, "g2"));
    expect(r.events.map((e) => e.type)).toEqual(["position.size-rejected", "stop.moved"]);
    expect(r.events[1].details).not.toHaveProperty("lots");
  });
});

it("leaves the money and the exposure where they were", () => {
  const d = priced();
  // Not the open risk, which follows the stop these edits do move.
  const figures = (x: DeskData) =>
    ["acc-1", "acc-2"].map((id) => {
      const account = x.accounts.find((a) => a.id === id);
      return { account, ...computeMetrics(account, x.positions.filter((p) => p.accountId === id), [], x.defaults, T0), openRisk: 0 };
    });
  const before = figures(d);
  expect(before[0].unrealizedPnl).not.toBe(0);
  expect(before[0].openExposure).toBeGreaterThan(0);
  for (const [, lots] of INVALID) expect(figures(edit(d, "g1", { stopLoss: 3710, lots }).data)).toEqual(before);
  // The figures do follow a size that is accepted, so the check above can fail.
  expect(figures(edit(d, "g1", { lots: 0.25 }).data)[0]).not.toEqual(before[0]);
});

it("a stop on its own is not a request about size", () => {
  for (const d of [priced(), frozen()]) {
    const r = edit(d, "g1", { stopLoss: 3710 });
    expect(at(r.data, "g1")).toEqual({ ...at(d, "g1"), stopLoss: 3710 });
    expect(r.events.map((e) => e.type)).toEqual(["stop.moved"]);
  }
});

it("what a browser really sends for an empty box is refused", () => {
  // NaN and the infinities all cross the wire as null.
  const wire = JSON.parse(JSON.stringify({ lots: Number.NaN })) as Record<string, unknown>;
  expect(edit(priced(), "g1", wire).events[0].details["condition.problem"]).toBe("missing");
  // A number too large for JavaScript arrives as infinity.
  const huge = JSON.parse('{"lots":1e999}') as Record<string, unknown>;
  expect(edit(priced(), "g1", huge).events[0].details["condition.problem"]).toBe("not-finite");
});

describe("the freeze still decides about valid sizes", () => {
  it("accepts a reduction and refuses an increase", () => {
    const d = frozen();
    expect(at(edit(d, "g1", { lots: 0.01 }).data, "g1").lots).toBe(0.01);
    const r = edit(d, "g1", { lots: 0.51 });
    expect(at(r.data, "g1").lots).toBe(0.5);
    expect(r.events[0].details.reason).toBe("account-valuation-frozen");
  });

  it("an invalid size does not use up the freeze's one journal line", () => {
    const r = edit(frozen(), "g1", { lots: -1 });
    expect(edit(r.data, "g1", { lots: 0.51 }).events[0].details.reason).toBe("account-valuation-frozen");
  });

  it("does not reach another account, whose increase is accepted", () => {
    const d = frozen();
    const r = edit(edit(d, "g1", { lots: 0 }).data, "g2", { lots: 0.9 });
    expect(at(r.data, "g2").lots).toBe(0.9);
    expect(at(r.data, "g1")).toBe(at(d, "g1"));
  });
});
