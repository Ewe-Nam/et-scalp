import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// About other controls, so entries are let through to reach them. The real
// policy is tested in `strategy/retirement.test.ts`.
vi.mock("../strategy/approvals", () => import("../strategy/approvals-fixture"));
vi.mock("../strategy/entry-rules", () => import("../strategy/entry-rules-fixture"));

import { INITIAL_ENGINE_STATE, type Proposal } from "../engine/types";
import { QUOTE_STALE_MS, type Quote } from "../quotes/types";
import { TEST_OPERATOR } from "../sim/admission-fixtures";
import { configFromStrategy } from "../strategy/assignment";
import { book, OPEN_CONFIG, series } from "../strategy/candle-fixtures";
import { ACTIVE_PARAMETERS } from "../strategy/parameters";
import type { RiskRuleSet, SimulatedPosition } from "../types";
import { accountFixture, assignmentFixture, PROVIDER, strategyFixture } from "./a4-fixtures";
import { loopFor, setAllLoops, syncLoops } from "./loops";
import { advance, applyCommand, applyQuoteSnapshot, decideProposal, seedDeskData } from "./reduce";
import type { DeskCommand, DeskData } from "./types";

/**
 * Master 04H.2. While an account holds a position nobody can price, it opens
 * nothing, whichever path asks.
 *
 * Gold offers a setup on a current price throughout. The euro position is the
 * one that loses its quote. Reducer-level, with fixed times and invented
 * prices: no Durable Object runs.
 */

const T0 = Date.UTC(2026, 0, 2, 12, 0, 0);
beforeEach(() => void vi.useFakeTimers({ toFake: ["Date"], now: T0 }));
afterEach(() => void vi.useRealTimers());

const quote = (symbol: string, bid: number, ask: number, at: number): Quote => ({
  symbol, instrument: symbol, bid, ask, mid: (bid + ask) / 2, spread: ask - bid, quotedAt: at, tradeable: true,
});
const gold = (at: number, bid = 3749.9) => quote("XAUUSD", bid, bid + 0.2, at);
const euro = (at: number, bid = 1.1) => quote("EURUSD", bid, bid + 0.0001, at);

const RULES: RiskRuleSet = {
  ...seedDeskData().defaults, positionsPerSetup: 1, partials: [], stopLossPips: 500, takeProfitPips: 900,
  maxHoldingMinutes: 0, breakEven: { enabled: false, triggerPips: 0, offsetPips: 0 },
  trailing: { enabled: false, startPips: 0, distancePips: 0 },
};
const euroPosition = (over: Partial<SimulatedPosition> = {}): SimulatedPosition => ({
  id: "e1", ticket: "E1", accountId: "acc-1", strategyId: "str-1", symbol: "EURUSD", direction: "long",
  lots: 0.01, initialLots: 0.01, entryPrice: 1.1, currentPrice: 1.1, markedAt: T0, stopLoss: 1.05, takeProfits: [],
  pipSize: 0.0001, pipValue: 10, openedAt: new Date(T0 - 7_200_000).toISOString(), status: "Open",
  orderType: "Market", spreadPoints: 10, slippagePoints: 5, markedToMarket: true, priceBasis: "quote", ...over,
});
const goldPosition = (over: Partial<SimulatedPosition> = {}) =>
  euroPosition({ id: "g1", ticket: "G1", symbol: "XAUUSD", entryPrice: 3740, currentPrice: 3745, stopLoss: 3700, pipSize: 0.1, ...over });

/** Two running accounts, both trading gold. */
function desk(positions: SimulatedPosition[], ids = ["acc-1", "acc-2"]): DeskData {
  const strategy = strategyFixture({ ...OPEN_CONFIG, accountIds: ids });
  const base: DeskData = {
    ...seedDeskData(), providers: [PROVIDER], accounts: ids.map((id) => accountFixture(id)), strategies: [strategy],
    assignments: ids.map((accountId, i) =>
      assignmentFixture({ id: `asg-${i}`, accountId, configFingerprint: `a3.1:test-${i}`, config: configFromStrategy(strategy) })),
    defaults: RULES, overrides: {}, accountLoops: {}, positions,
  };
  return setAllLoops(syncLoops(base, T0), "Running", T0);
}
const quoted = (d: DeskData, now: number, quotes: Quote[]) =>
  applyQuoteSnapshot(d, {
    quotes: Object.fromEntries(quotes.map((q) => [q.symbol, q])), problems: {}, unsupported: [], fetchedAt: now, source: "test",
  }, now);
const CANDLES = book(series("pullback", { now: T0, mode: "live" }));
const tick = (d: DeskData, now: number, quotes: Quote[]) =>
  advance(quoted(d, now, quotes), now, () => 0.5, TEST_OPERATOR, { candles: CANDLES, parameters: ACTIVE_PARAMETERS });

const PROPOSAL: Proposal = {
  proposalId: "prop-000001", deskId: TEST_OPERATOR, symbol: "XAUUSD", direction: "long", entryType: "market",
  entryPrice: null, stopLoss: 3700, takeProfits: [3800], strategyId: "engine-strat", regime: "trend",
  setupScore: 0.8, createdAt: T0, expiresAt: T0 + 600_000,
};
const bind = (d: DeskData): DeskData => ({ ...d, engine: { ...(d.engine ?? INITIAL_ENGINE_STATE), bound: true, lastSeenAt: Date.now() } });
const propose = (d: DeskData, over: Partial<Proposal> & Record<string, unknown> = {}) =>
  decideProposal(bind(d), { type: "ingestProposal", proposal: { ...PROPOSAL, ...over }, receivedAt: Date.now(), deskId: TEST_OPERATOR }, null);

const added = (before: DeskData, after: DeskData) =>
  after.positions.filter((p) => !before.positions.some((q) => q.id === p.id)).map((p) => p.accountId);
const verdicts = (r: ReturnType<typeof propose>) =>
  r.record.accounts?.map((a) => [a.accountId, a.outcome.kind === "rejected" ? a.outcome.reason : "accepted"]);
const REASON = "account-valuation-frozen";
const refusals = (events: ReturnType<typeof tick>["events"]) => events.filter((e) => e.message.includes("valuation is not current"));

describe("the fixture itself", () => {
  it("lets both paths in on both accounts when every price is current", () => {
    const d = desk([euroPosition()]);
    expect(added(d, tick(d, T0, [gold(T0), euro(T0)]).data).sort()).toEqual(["acc-1", "acc-2"]);
    expect(added(d, propose(quoted(d, T0, [gold(T0), euro(T0)])).result.data).sort()).toEqual(["acc-1", "acc-2"]);
  });
});

describe("a built-in signal", () => {
  it("opens nothing on the account with the frozen position, and still opens on the other", () => {
    const d = desk([euroPosition()]);
    const r = tick(d, T0, [gold(T0), euro(T0 - QUOTE_STALE_MS - 1)]);
    expect(added(d, r.data)).toEqual(["acc-2"]);
    expect(loopFor(r.data, "acc-1")?.decisions?.["*"]).toMatchObject({
      reason: REASON, conditions: { frozenSymbols: "EURUSD", frozenSince: new Date(T0).toISOString() },
    });
    expect(loopFor(r.data, "acc-1")?.botState).toBe("Running");
    expect(r.data.botState).toBe("Running");
  });

  it("is refused for a missing quote and for a closed market alike", () => {
    const d = desk([euroPosition()], ["acc-1"]);
    for (const quotes of [[gold(T0)], [gold(T0), { ...euro(T0), tradeable: false }]]) {
      expect(added(d, tick(d, T0, quotes).data)).toEqual([]);
    }
  });
});

describe("an engine proposal", () => {
  it("is refused on that account and taken on the other", () => {
    const d = tick(desk([euroPosition()]), T0, [gold(T0)]).data;
    const before = { ...d, positions: [d.positions.find((p) => p.id === "e1")!] };
    const r = propose(before);
    expect(verdicts(r)).toEqual([["acc-1", REASON], ["acc-2", "accepted"]]);
    expect(added(before, r.result.data)).toEqual(["acc-2"]);
  });

  it("is refused when the quote aged out after the last tick, before anything flagged it", () => {
    const d = quoted(desk([euroPosition()], ["acc-1"]), T0, [gold(T0 + QUOTE_STALE_MS + 1), euro(T0)]);
    expect(d.positions[0].unmanaged).toBeUndefined();
    vi.setSystemTime(T0 + QUOTE_STALE_MS);
    expect(verdicts(propose(d))).toEqual([["acc-1", "accepted"]]);
    vi.setSystemTime(T0 + QUOTE_STALE_MS + 1);
    const r = propose(d);
    expect(verdicts(r)).toEqual([["acc-1", REASON]]);
    // Judged for this decision only. The tick owns the stored flag.
    expect(r.result.data.positions).toEqual(d.positions);
  });

  it("cannot talk its way past with fields of its own", () => {
    const d = quoted(desk([euroPosition()], ["acc-1"]), T0, [gold(T0)]);
    const r = propose(d, { unmanaged: null, frozen: false, accountId: "acc-2", valuationCurrent: true });
    expect(verdicts(r)).toEqual([["acc-1", REASON]]);
    expect(added(d, r.result.data)).toEqual([]);
  });

  it("tells the engine neither the account nor the symbol, and tells the operator both", () => {
    const r = propose(quoted(desk([euroPosition()], ["acc-1"]), T0, [gold(T0)]));
    const o = r.record.outcome;
    expect(o).toMatchObject({ kind: "rejected", reason: REASON, control: "EURUSD" });
    expect(o.kind === "rejected" && o.detail).not.toMatch(/EURUSD|acc-1/);
    expect(r.result.events).toHaveLength(1);
    expect(r.result.events[0]).toMatchObject({ accountId: "acc-1", details: { decision: REASON, "condition.frozenSymbols": "EURUSD" } });
    expect(r.result.events[0].message).toMatch(/Account acc-1.*risk admission is unavailable.*EURUSD/);
  });

  it("is journalled once while the answer is the same, and again when the symbols change", () => {
    let d = quoted(desk([euroPosition()], ["acc-1"]), T0, [gold(T0)]);
    const lines: number[] = [];
    for (let i = 0; i < 5; i += 1) {
      const r = propose(d, { proposalId: `prop-00000${i}` });
      lines.push(r.result.events.length);
      d = r.result.data;
    }
    expect(lines).toEqual([1, 0, 0, 0, 0]);
    d = { ...d, positions: [...d.positions, euroPosition({ id: "x", symbol: "GBPUSD" })] };
    const more = propose(d, { proposalId: "prop-000009" }).result.events;
    expect(more.map((e) => e.details?.["condition.frozenSymbols"])).toEqual(["EURUSD, GBPUSD"]);
  });
});

describe("other ways in", () => {
  const pending = (accountId: string) =>
    goldPosition({ id: `p-${accountId}`, accountId, status: "Pending", orderType: "Buy Limit", entryPrice: 3760, takeProfits: [], stopLoss: 3700,
      rules: { kind: "breakout", parameters: "approved-paper-1", configFingerprint: null } });

  it("a resting order waits on that account, uncancelled, and fills on the other", () => {
    const d = { ...desk([euroPosition(), pending("acc-1"), pending("acc-2")]), strategies: [] };
    const held = tick(d, T0, [gold(T0)]);
    const status = (x: DeskData) => x.positions.filter((p) => p.symbol === "XAUUSD").map((p) => [p.accountId, p.status]);
    expect(status(held.data)).toEqual([["acc-1", "Pending"], ["acc-2", "Open"]]);
    const back = tick(held.data, T0 + 2_500, [gold(T0 + 2_500), euro(T0 + 2_500)]);
    expect(status(back.data)).toEqual([["acc-1", "Open"], ["acc-2", "Open"]]);
  });

  it("a resting order that cannot be priced is not itself a frozen valuation", () => {
    const d = desk([euroPosition({ status: "Pending", orderType: "Buy Limit" })], ["acc-1"]);
    expect(added(d, tick(d, T0, [gold(T0)]).data)).toEqual(["acc-1"]);
    // Nor does it hold back another resting order that can be.
    const two = desk([euroPosition({ status: "Pending", orderType: "Buy Limit" }), pending("acc-1")], ["acc-1"]);
    const r = tick({ ...two, strategies: [] }, T0, [gold(T0)]);
    expect(r.data.positions.map((x) => [x.symbol, x.status])).toEqual([["EURUSD", "Pending"], ["XAUUSD", "Open"]]);
  });

  it("an edit from the browser cannot clear the flag, or move the position to another account", () => {
    const d = tick(desk([euroPosition()], ["acc-1"]), T0, [gold(T0)]).data;
    const forged = {
      type: "modifyPosition", id: "e1",
      patch: { stopLoss: 1.06, unmanaged: null, accountId: "acc-2", status: "Pending", markedAt: T0 + 1e9, priceBasis: "modelled" },
    } as unknown as DeskCommand;
    const r = applyCommand(d, forged, { operatorId: TEST_OPERATOR, now: T0 });
    expect(r.data.positions).toEqual([{ ...d.positions[0], stopLoss: 1.06 }]);
    expect(r.events[0].details).toEqual({ stopLoss: 1.06, simulated: true });
    expect(verdicts(propose(r.data))).toEqual([["acc-1", REASON]]);
  });

  it("a proposal sent as an ordinary command meets the same gate", () => {
    const d = bind(quoted(desk([euroPosition()], ["acc-1"]), T0, [gold(T0)]));
    const r = applyCommand(d, { type: "ingestProposal", proposal: PROPOSAL, receivedAt: T0, deskId: TEST_OPERATOR }, { operatorId: TEST_OPERATOR, now: T0 });
    expect(added(d, r.data)).toEqual([]);
  });

  it("looking at another account does not change which one is blocked", () => {
    const d = { ...desk([euroPosition()]), selectedAccountId: "acc-2" };
    expect(added(d, tick(d, T0, [gold(T0)]).data)).toEqual(["acc-2"]);
  });
});

describe("the rest of the affected account", () => {
  it("keeps marking and managing the positions it can price, and leaves the frozen one alone", () => {
    const frozen = euroPosition({ stopLoss: 1.09 });
    const d = desk([frozen, goldPosition(), goldPosition({ id: "g2", ticket: "G2", stopLoss: 3750 })], ["acc-1"]);
    // The euro's stale price is through its stop. It must not count.
    const r = tick(d, T0, [gold(T0), euro(T0 - 21_000, 1.0)]);
    expect(r.data.positions).toEqual([
      { ...frozen, unmanaged: { reason: "quote-stale", since: T0, told: false } },
      goldPosition({ currentPrice: 3749.9, markedAt: T0 }),
    ]);
    // The bid less five points: 04H's fill.
    expect(r.data.closedTrades[0]).toMatchObject({ ticket: "G2", exitReason: "Stop loss", exitPrice: 3749.85 });
  });
});

describe("recovery", () => {
  it("waits for every open position, then admits again on both paths", () => {
    const pound = euroPosition({ id: "x1", ticket: "X1", symbol: "GBPUSD" });
    const d = desk([euroPosition(), pound], ["acc-1"]);
    const none = tick(d, T0, [gold(T0)]).data;
    const at = T0 + 2_500;
    vi.setSystemTime(at);
    const half = tick(none, at, [gold(at), euro(at)]).data;
    expect(added(d, half)).toEqual([]);
    expect(loopFor(half, "acc-1")?.decisions?.["*"]?.conditions.frozenSymbols).toBe("GBPUSD");
    const all = [gold(at), euro(at), { ...euro(at), symbol: "GBPUSD" }];
    expect(added(d, tick(half, at, all).data)).toEqual(["acc-1"]);

    // For a proposal the engine must be the one deciding, so nothing opens on the tick.
    const cleared = tick(bind(half), at, all).data;
    expect(cleared.positions.some((p) => p.unmanaged)).toBe(false);
    expect(verdicts(propose(cleared))).toEqual([["acc-1", "accepted"]]);
  });

  it("lifts only this restriction: another limit still refuses", () => {
    const d = { ...desk([euroPosition()], ["acc-1"]), defaults: { ...RULES, maxOpenPositions: 1 } };
    const frozen = tick(d, T0, [gold(T0)]).data;
    expect(loopFor(frozen, "acc-1")?.decisions?.["*"]?.reason).toBe(REASON);
    const back = tick(frozen, T0 + 2_500, [gold(T0 + 2_500), euro(T0 + 2_500)]).data;
    expect(added(d, back)).toEqual([]);
    expect(loopFor(back, "acc-1")?.decisions?.["*"]?.reason).toBe("max-open-positions");
  });
});

describe("the journal", () => {
  it("says it once for a long freeze, naming the account and the symbol", () => {
    let d = desk([euroPosition()], ["acc-1"]);
    const seen: Array<[number, string | null, string]> = [];
    for (let t = T0; t <= T0 + 600_000; t += 2_500) {
      const r = tick(d, t, [gold(t)]);
      d = r.data;
      for (const e of refusals(r.events)) seen.push([t - T0, e.accountId, e.message]);
    }
    expect(seen).toEqual([[62_500, "acc-1", expect.stringMatching(/Account acc-1: risk admission is unavailable.*\(EURUSD\)/)]]);
    expect(d.positions.map((p) => p.id)).toEqual(["e1"]);
  });

  it("stays silent through short gaps, though each one blocks", () => {
    let d = desk([euroPosition()], ["acc-1"]);
    const lines: unknown[] = [];
    for (let i = 0; i < 10; i += 1) {
      const t = T0 + i * 2_500;
      const r = tick(d, t, i % 2 ? [gold(t, 3749.9), euro(t)] : [gold(t)]);
      if (i === 0) expect(loopFor(r.data, "acc-1")?.decisions?.["*"]?.reason).toBe(REASON);
      lines.push(...refusals(r.events));
      d = r.data;
    }
    expect(lines).toEqual([]);
  });
});
