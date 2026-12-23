import { readdirSync, readFileSync } from "node:fs";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { StrategyApprovals } from "./approvals";

/**
 * Master 05.1. The three built-in strategy types may not open positions.
 *
 * Runs on the real policy. `allow` swaps it for a control run only, to show the
 * same desk would have opened, so that no refusal here passes for another
 * reason. Reducer-level, with fixed times and invented prices.
 */
const swap = vi.hoisted(() => ({ to: null as StrategyApprovals | null }));
vi.mock("./approvals", async (original) => {
  const real = await original<typeof import("./approvals")>();
  return { get STRATEGY_APPROVALS() { return swap.to ?? real.STRATEGY_APPROVALS; } };
});

vi.mock("./entry-rules", () => import("./entry-rules-fixture"));

import { INITIAL_ENGINE_STATE, type Proposal } from "../engine/types";
import { accountFixture, PROVIDER, strategyFixture } from "../desk/a4-fixtures";
import { loopFor, setAllLoops, syncLoops } from "../desk/loops";
import { advance, applyCommand, applyQuoteSnapshot, decideProposal, seedDeskData } from "../desk/reduce";
import type { DeskCommand, DeskData } from "../desk/types";
import type { Quote } from "../quotes/types";
import { TEST_OPERATOR } from "../sim/admission-fixtures";
import { describeEntryBlock } from "../sim/signals";
import type { RiskRuleSet, RulesUsed, SimulatedPosition, StrategyKind, StrategyProfile } from "../types";
import { configFromStrategy, fingerprintConfig } from "./assignment";
import { STRATEGY_APPROVALS } from "./approvals";
import { book, OPEN_CONFIG, series, type Shape } from "./candle-fixtures";
import { strategyRefusal } from "./entry-policy";
import { ACTIVE_PARAMETERS } from "./parameters";

const T0 = Date.UTC(2026, 0, 2, 12, 0, 0);
beforeEach(() => void vi.useFakeTimers({ toFake: ["Date"], now: T0 }));
afterEach(() => {
  swap.to = null;
  vi.useRealTimers();
});
/** Run with one type approved, then put the real policy back. */
function allow<T>(kind: string, run: () => T): T {
  swap.to = { approved: [kind], retired: [] };
  try { return run(); } finally { swap.to = null; }
}

const KINDS: Array<[StrategyKind, Shape]> = [
  ["momentum-pullback", "pullback"], ["mean-reversion", "spike"], ["breakout", "spike"],
];
const RULES: RiskRuleSet = {
  ...seedDeskData().defaults, positionsPerSetup: 1, partials: [], stopLossPips: 500, takeProfitPips: 900,
  maxHoldingMinutes: 0, breakEven: { enabled: false, triggerPips: 0, offsetPips: 0 },
  trailing: { enabled: false, startPips: 0, distancePips: 0 },
};
const stamp = (kind: string): RulesUsed => ({ kind: kind as StrategyKind, parameters: "approved-paper-1", configFingerprint: null });
const held = (over: Partial<SimulatedPosition> = {}): SimulatedPosition => ({
  id: "g1", ticket: "G1", accountId: "acc-1", strategyId: "str-1", symbol: "XAUUSD", direction: "long",
  lots: 0.5, initialLots: 0.5, entryPrice: 3740, currentPrice: 3745, markedAt: T0, stopLoss: 3700, takeProfits: [],
  pipSize: 0.1, pipValue: 10, openedAt: new Date(T0 - 7_200_000).toISOString(), status: "Open", orderType: "Market",
  spreadPoints: 20, slippagePoints: 5, markedToMarket: true, priceBasis: "quote", ...over,
});
/** A buy limit the market is already through, so only the policy can hold it. */
const resting = (over: Partial<SimulatedPosition> = {}) =>
  held({ id: "r1", ticket: "R1", status: "Pending", orderType: "Buy Limit", entryPrice: 3760, ...over });

function desk(config: Partial<StrategyProfile> = {}, over: Partial<DeskData> = {}): DeskData {
  const base: DeskData = {
    ...seedDeskData(), providers: [PROVIDER], accounts: [accountFixture("acc-1")],
    strategies: [strategyFixture({ ...OPEN_CONFIG, ...config, accountIds: ["acc-1"] })],
    defaults: RULES, overrides: {}, accountLoops: {}, ...over,
  };
  return setAllLoops(syncLoops(base, T0), "Running", T0);
}
const quoted = (d: DeskData, now: number, bid: number) =>
  applyQuoteSnapshot(d, {
    quotes: { XAUUSD: { symbol: "XAUUSD", instrument: "XAU_USD", bid, ask: bid + 0.2, mid: bid + 0.1, spread: 0.2, quotedAt: now, tradeable: true } as Quote },
    problems: {}, unsupported: [], fetchedAt: now, source: "test",
  }, now);
const tick = (d: DeskData, shape: Shape = "flat", bid = 3749.9, now = T0) =>
  advance(quoted(d, now, bid), now, () => 0.5, TEST_OPERATOR, {
    candles: book(series(shape, { now: T0, mode: "live" })), parameters: ACTIVE_PARAMETERS,
  });
const reason = (d: DeskData) => loopFor(d, "acc-1")?.decisions?.["*"]?.reason;

const PROPOSAL: Proposal = {
  proposalId: "prop-000001", deskId: TEST_OPERATOR, symbol: "XAUUSD", direction: "long", entryType: "market",
  entryPrice: null, stopLoss: 3700, takeProfits: [3800], strategyId: "engine-strat", regime: "trend",
  setupScore: 0.8, createdAt: T0, expiresAt: T0 + 600_000,
};
const bound = (d: DeskData): DeskData =>
  quoted({ ...d, engine: { ...INITIAL_ENGINE_STATE, bound: true, lastSeenAt: T0 } }, T0, 3749.9);
const propose = (d: DeskData, over: Record<string, unknown> = {}) =>
  decideProposal(bound(d), {
    type: "ingestProposal", proposal: { ...PROPOSAL, ...over }, deskId: TEST_OPERATOR, receivedAt: T0,
  } as Extract<DeskCommand, { type: "ingestProposal" }>);
const send = (d: DeskData, command: unknown) =>
  applyCommand(d, command as DeskCommand, { now: T0 } as Parameters<typeof applyCommand>[2]);

describe("the policy", () => {
  it("approves nothing and retires the three built-in types", () => {
    expect(STRATEGY_APPROVALS.approved).toEqual([]);
    expect([...STRATEGY_APPROVALS.retired].sort()).toEqual(["breakout", "mean-reversion", "momentum-pullback"]);
  });

  it("refuses anything it does not name, whatever it looks like", () => {
    for (const kind of ["momentum-pullback-v2", "Breakout", "approved", "", "__proto__", "length", undefined, null, 0, ["breakout"], {}]) {
      expect(strategyRefusal(kind), String(kind)).toBe("strategy-not-approved");
    }
  });

  it("lets retirement win over approval", () => {
    swap.to = { approved: ["breakout"], retired: ["breakout"] };
    expect(strategyRefusal("breakout")).toBe("strategy-retired");
  });

  it("cannot be overridden by anything in the app, and the retired rules are gone", async () => {
    const files = readdirSync("src", { recursive: true, encoding: "utf8" })
      .map((f) => f.replaceAll("\\", "/"))
      .filter((f) => /\.tsx?$/.test(f) && !f.endsWith(".test.ts"));
    const using = (what: RegExp) => files.filter((f) => what.test(readFileSync(`src/${f}`, "utf8"))).sort();
    expect(using(/approvals-fixture|entry-rules-fixture/)).toEqual([]);
    // Everything that so much as names an approvals value.
    expect(using(/approvals/i)).toEqual([
      "lib/strategy/approvals-fixture.ts", "lib/strategy/approvals.ts",
      "lib/strategy/entry-policy.ts", "lib/strategy/entry-rules.ts",
    ]);
    const real = await vi.importActual<typeof import("./entry-rules")>("./entry-rules");
    expect(real.ENTRY_RULES).toEqual({});
  });
});

describe.each(KINDS)("%s", (kind, shape) => {
  it("opens nothing on its own setup, and says why once", () => {
    expect(allow(kind, () => tick(desk({ kind }), shape)).data.positions).toHaveLength(1);

    const first = tick(desk({ kind }), shape);
    expect(first.data.positions).toHaveLength(0);
    expect(reason(first.data)).toBe("strategy-retired");
    expect(first.events.map((e) => [e.type, e.details?.decision])).toEqual([["signal.rejected", "strategy-retired"]]);
    expect(tick(first.data, shape, 3749.9, T0 + 2_500).events).toEqual([]);
  });

  it("opens nothing for an engine proposal", () => {
    expect(allow(kind, () => propose(desk({ kind }))).record.outcome.kind).toBe("accepted");

    const r = propose(desk({ kind }));
    expect(r.record.outcome).toMatchObject({ kind: "rejected", reason: "strategy-retired" });
    expect(r.result.data.positions).toHaveLength(0);
    expect(r.result.events.map((e) => e.type)).toEqual(["engine.proposal-rejected"]);
  });

  it("does not fill a resting order, and keeps it with the reason", () => {
    const d = desk({ kind }, { positions: [resting({ rules: stamp(kind) })] });
    expect(allow(kind, () => tick(d)).data.positions[0].status).toBe("Open");

    const r = tick(d);
    expect(r.data.positions).toHaveLength(1);
    expect(r.data.positions[0]).toMatchObject({
      status: "Pending", rules: stamp(kind), entryBlocked: { reason: "strategy-retired", since: T0 },
    });
    const told = r.events.filter((e) => e.details?.ticket === "R1");
    expect(told).toHaveLength(1);
    expect(told[0]).toMatchObject({ type: "signal.rejected", accountId: "acc-1", details: { strategyKind: kind } });
    // Not repeated, and still not filled.
    const again = tick(r.data, "flat", 3749.9, T0 + 2_500);
    expect(again.data.positions[0]).toMatchObject({ status: "Pending", entryBlocked: { since: T0 } });
    expect(again.events).toEqual([]);
  });

  it("still manages a position it opened: marks, stop, target, trailing", () => {
    const d = desk({ kind }, { positions: [held({ rules: stamp(kind) })] });
    expect(tick(d, "flat", 3748).data.positions[0].currentPrice).toBe(3748);

    const stopped = tick(d, "flat", 3699);
    expect(stopped.data.positions).toHaveLength(0);
    expect(stopped.data.closedTrades[0]).toMatchObject({ exitReason: "Stop loss", rules: { kind } });
    expect(stopped.events.some((e) => e.type === "stop.loss-hit")).toBe(true);

    const ladder = held({ rules: stamp(kind), takeProfits: [{ label: "TP1", price: 3745, closePercent: 50, hit: false }] });
    const part = tick(desk({ kind }, { positions: [ladder] })).data;
    expect(part.positions[0]).toMatchObject({ status: "Partially Closed", lots: 0.25 });
    expect(part.closedTrades[0].exitReason).toBe("Take profit");

    const trailing = { ...RULES, trailing: { enabled: true, startPips: 50, distancePips: 30 } };
    const trailed = tick(desk({ kind }, { positions: [held()], defaults: trailing })).data.positions[0];
    expect(trailed.stopLoss).toBeCloseTo(3746.9, 6);
  });
});

describe("what a caller claims", () => {
  const claims = {
    approved: true, retired: false, approvals: { approved: ["breakout", "momentum-pullback"], retired: [] },
    entryPolicy: "approved", status: "approved",
  };

  it("an approval sent with a strategy changes nothing", () => {
    const d = desk();
    const r = send(d, { type: "upsertStrategy", strategy: { ...d.strategies[0], ...claims } });
    const after = tick(r.data, "pullback");
    expect(after.data.positions).toHaveLength(0);
    expect(reason(after.data)).toBe("strategy-retired");
  });

  it("a retired strategy sent under a new type name is still refused", () => {
    const d = desk();
    const r = send(d, { type: "upsertStrategy", strategy: { ...d.strategies[0], ...claims, kind: "momentum-pullback-v2" } });
    const after = tick(r.data, "pullback");
    expect(after.data.positions).toHaveLength(0);
    expect(reason(after.data)).toBe("strategy-not-approved");
    expect(propose(r.data).record.outcome).toMatchObject({ kind: "rejected", reason: "strategy-not-approved" });
  });

  it("an assignment is judged by its own stored type, not its parent's", async () => {
    const parent = strategyFixture({ ...OPEN_CONFIG, kind: "momentum-pullback", accountIds: ["acc-1"] });
    const config = { ...configFromStrategy(parent), kind: "breakout" as const };
    const print = (await fingerprintConfig(config)) as string;
    const d = applyCommand(
      desk(),
      { type: "upsertAssignment", assignment: { id: "asg-1", strategyId: "str-1", accountId: "acc-1", config, enabled: true, ...claims } } as unknown as DeskCommand,
      { now: T0, assignmentFingerprint: print } as Parameters<typeof applyCommand>[2],
    ).data;
    expect(d.assignments).toHaveLength(1);
    // The parent's type approved, the assignment's not.
    allow("momentum-pullback", () => {
      expect(tick(d, "spike").data.positions).toHaveLength(0);
      expect(propose(d).record.outcome.kind).toBe("rejected");
    });
    expect(allow("breakout", () => tick(d, "spike")).data.positions).toHaveLength(1);
    expect(reason(tick(d, "spike").data)).toBe("strategy-retired");
  });

  it("an approval sent with a proposal changes nothing", () => {
    const r = propose(desk(), { ...claims, strategyId: "approved-strategy", kind: "approved" });
    expect(r.record.outcome).toMatchObject({ kind: "rejected", reason: "strategy-retired" });
    expect(r.result.data.positions).toHaveLength(0);
  });

  it("an edit cannot release a resting order, or restamp it", () => {
    const d = tick(desk({}, { positions: [resting({ rules: stamp("breakout") })] })).data;
    const r = send(d, {
      type: "modifyPosition", id: "r1",
      patch: { stopLoss: 3690, status: "Open", rules: stamp("other"), entryBlocked: undefined, strategyId: "x" },
    });
    expect(r.data.positions[0]).toMatchObject({
      status: "Pending", stopLoss: 3690, strategyId: "str-1", rules: stamp("breakout"), entryBlocked: { reason: "strategy-retired" },
    });
    expect(tick(r.data).data.positions[0].status).toBe("Pending");
  });
});

describe("a resting order", () => {
  it("with no stamp is refused, even once its strategy's type is approved", () => {
    const d = desk({}, { positions: [resting()] });
    expect(tick(d).data.positions[0].entryBlocked?.reason).toBe("strategy-retired");
    const p = allow("momentum-pullback", () => tick(d)).data.positions.find((x) => x.id === "r1")!;
    expect(p).toMatchObject({ status: "Pending", entryBlocked: { reason: "strategy-not-approved" } });
  });

  it("whose strategy is gone is refused", () => {
    const p = tick({ ...desk({}, { positions: [resting()] }), strategies: [] }).data.positions[0];
    expect(p).toMatchObject({ status: "Pending", entryBlocked: { reason: "strategy-not-approved" } });
  });

  it("is marked even while its symbol has no price", () => {
    const d = desk({}, { positions: [resting({ symbol: "EURUSD", rules: stamp("breakout") })] });
    expect(tick(d).data.positions[0]).toMatchObject({ status: "Pending", entryBlocked: { reason: "strategy-retired" } });
  });

  it("can still be cancelled by the operator", () => {
    const d = tick(desk({}, { positions: [resting({ rules: stamp("breakout") })] })).data;
    expect(send(d, { type: "closePosition", id: "r1" }).data.positions).toHaveLength(0);
  });
});

describe("everything else on the desk", () => {
  it("lets the operator reduce, re-stop and close, one or all", () => {
    const d = tick(desk({}, { positions: [held({ rules: stamp("breakout") })] })).data;
    const cut = send(d, { type: "modifyPosition", id: "g1", patch: { lots: 0.2, stopLoss: 3720 } });
    expect(cut.data.positions[0]).toMatchObject({ lots: 0.2, stopLoss: 3720 });
    const closed = send(cut.data, { type: "closePosition", id: "g1" });
    expect(closed.data.positions).toHaveLength(0);
    expect(closed.data.closedTrades[0]).toMatchObject({ exitReason: "Manual close", rules: { kind: "breakout" } });
    expect(closed.events).toHaveLength(1);
    expect(send(d, { type: "closeAllPositions" }).data.positions).toHaveLength(0);
  });

  it("does not close, or mark as blocked, a position that is open", () => {
    const p = tick(desk({}, { positions: [held()] })).data.positions[0];
    expect(p.status).toBe("Open");
    expect(p).not.toHaveProperty("entryBlocked");
  });

  it("still halts the account on its daily loss", () => {
    const lost = {
      id: "c1", ticket: "C1", accountId: "acc-1", symbol: "XAUUSD", direction: "long" as const, lots: 1, entryPrice: 3750,
      exitPrice: 3700, openedAt: new Date(T0 - 7_200_000).toISOString(), closedAt: new Date(T0 - 3_600_000).toISOString(),
      pnl: -5_000, rMultiple: -1, strategyId: "str-1", exitReason: "Stop loss" as const,
    };
    const r = tick(desk({}, { closedTrades: [lost], defaults: { ...RULES, dailyLossLimit: 100 } }));
    expect(r.events.map((e) => [e.type, e.details?.reason])).toEqual([["risk.circuit-breaker", "daily-loss"]]);
  });

  it("changes nothing on the desk but the decision it records", () => {
    const d = desk();
    const before = quoted(d, T0, 3749.9);
    const after = tick(d, "pullback").data;
    for (const key of ["accounts", "strategies", "assignments", "defaults", "overrides", "providers", "positions", "closedTrades", "botState", "newsPolicy"] as const) {
      expect(after[key], key).toEqual(before[key]);
    }
    expect(loopFor(after, "acc-1")?.botState).toBe("Running");
  });

  it("tells the operator before the bot is started", () => {
    const d = desk();
    expect(describeEntryBlock(d.accounts[0], d.strategies[0])?.detail).toMatch(/retired strategy type/);
    const started = send(d, { type: "setBotState", state: "Running" });
    expect(started.events.map((e) => e.type)).toEqual(["bot.start", "bot.blocked"]);
    const future = { ...d.strategies[0], kind: "future" as StrategyKind };
    expect(describeEntryBlock(d.accounts[0], future)?.detail).toMatch(/not approved/);
    expect(allow("future", () => describeEntryBlock(d.accounts[0], future))).toBeNull();
  });
});
