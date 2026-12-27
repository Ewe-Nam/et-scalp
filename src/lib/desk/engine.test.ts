import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// About other controls, so entries are let through to reach them. The real
// policy is tested in `strategy/retirement.test.ts`.
vi.mock("../strategy/approvals", () => import("../strategy/approvals-fixture"));
vi.mock("../strategy/entry-rules", () => import("../strategy/entry-rules-fixture"));

import { setAllLoops, syncLoops } from "./loops";
import {
  advance as advanceWith,
  applyCommand as applyCommandWith,
  decideProposal,
  seedDeskData,
} from "./reduce";
import { eligibleAccount, TEST_OPERATOR } from "../sim/admission-fixtures";
import { book, series, type Shape } from "../strategy/candle-fixtures";
import { APPROVED_PAPER_PARAMETERS } from "../strategy/parameters";
import type { CommandContext, CommandResult, DeskCommand } from "./types";
/**
 * Master 04C.3 gave `applyCommand` a third argument: the operator context the
 * server supplies. These suites predate it and test commands that carry no
 * restriction evidence, so they run under a fixed authenticated operator and
 * behave exactly as before.
 */
const TEST_CTX: CommandContext = { operatorId: "user-test-operator", now: Date.now() };
const applyCommand = (data: DeskData, command: DeskCommand): CommandResult =>
  applyCommandWith(data, command, { ...TEST_CTX, now: Date.now() });

/**
 * Master 04D gave `advance` the operator who owns the desk. These suites run
 * as that operator, which is what lets their eligible account open anything.
 */
const advance = (
  data: DeskData,
  now: number,
  random?: () => number,
  shape: Shape = "pullback",
): CommandResult =>
  advanceWith(data, now, random ?? Math.random, TEST_OPERATOR, {
    // Master 04G: entries come from candles, so the tick is given some. They
    // carry the mode of the desk's own feed, as the loader's would.
    candles: book(
      series(shape, { now, mode: data.feed.status === "live" ? "live" : "simulated" }),
    ),
    parameters: APPROVED_PAPER_PARAMETERS,
  });

import { connectivity, degradedReason, engineFresh, engineState } from "./engine";
import { deskExists } from "../engine/desks";
import {
  ENGINE_STALE_SECONDS,
  INITIAL_ENGINE_STATE,
  type DeskEngineState,
  type Proposal,
} from "../engine/types";
import type { DeskData } from "./types";
import type {
  BrokerAccount,
  RiskRuleSet,
  SimulatedPosition,
  StrategyProfile,
} from "../types";

/**
 * The desk deciding about engine proposals.
 *
 * Two things are pinned here, and the second matters more than the first.
 *
 * The first is that a proposal is checked rather than trusted. Every rejection
 * below is the desk refusing something that arrived over an authenticated
 * channel with a valid signature and a well-formed payload, because
 * authentication says who sent it and nothing about whether it should happen.
 *
 * The second is that none of this changed the desk that is not bound. An
 * unbound desk runs the generator it always ran, with the same gates and the
 * same behaviour, and the regression tests at the bottom exist because that is
 * the thing a deploy could silently break for every existing operator.
 */

const NOW = Date.UTC(2026, 0, 2, 12, 0, 0);

/**
 * Pin the clock `decideProposal` reads to the fixtures' own moment.
 *
 * Since Master 04G a proposal is held to the account's trading sessions, so
 * against the real clock these suites would pass or fail by time of day.
 */
beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"], now: NOW });
});
afterEach(() => {
  vi.useRealTimers();
});
const ALWAYS = () => 0;
const NEVER = () => 1;

const RULES: RiskRuleSet = {
  ...seedDeskData().defaults,
  sizingMode: "fixed-lot",
  baseLotSize: 0.5,
  positionsPerSetup: 1,
  partials: [],
  breakEven: { enabled: false, triggerPips: 0, offsetPips: 0 },
  trailing: { enabled: false, startPips: 0, distancePips: 0 },
  maxAccountExposurePct: 0,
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

const BASE_ACCOUNT: BrokerAccount = {
  id: "acc-1",
  kind: "broker",
  providerId: null,
  broker: "Test Broker",
  platform: "MT5",
  label: "Test Account",
  mode: "Paper",
  status: "Connected",
  server: "test-server",
  accountId: "0000",
  currency: "USD",
  balance: 10_000,
  equity: 10_000,
  freeMargin: 10_000,
  leverage: 500,
  symbolMap: [],
  enabled: true,
  automationEnabled: true,
  lastUpdate: new Date(NOW).toISOString(),
};

// Declared on a fixture provider and carrying genuine, account-bound
// eligibility, so the suites below test what they were written to test
// rather than all failing at the Master 04D eligibility gate.
const { account: ELIGIBLE, providers: PROVIDERS } = eligibleAccount(BASE_ACCOUNT);
const ACCOUNT = ELIGIBLE;

const STRATEGY: StrategyProfile = {
  id: "str-1",
  name: "Test Strategy",
  preset: "Balanced",
  kind: "momentum-pullback",
  accountIds: ["acc-1"],
  symbols: ["XAUUSD"],
  direction: "both",
  timeframe: "5m",
  sessions: ["London"],
  customWindow: { enabled: false, start: "08:00", end: "17:00" },
  trendFilter: true,
  volatilityFilter: true,
  spreadLimitPoints: 0,
  cooldownSeconds: 0,
  entrySensitivity: 10,
  updatedAt: new Date(NOW).toISOString(),
};

const POSITION: SimulatedPosition = {
  id: "pos-1",
  ticket: "T-1",
  accountId: "acc-1",
  strategyId: "str-1",
  symbol: "XAUUSD",
  direction: "long",
  lots: 0.5,
  initialLots: 0.5,
  entryPrice: 3750,
  currentPrice: 3755,
  stopLoss: 3700,
  takeProfits: [],
  pipSize: 0.1,
  pipValue: 1,
  openedAt: new Date(NOW - 60_000).toISOString(),
  status: "Open",
  orderType: "Market",
  spreadPoints: 20,
  slippagePoints: 0,
  markedToMarket: false,
};

/**
 * Phase A4: give the fixture's own accounts their loops.
 *
 * `seedDeskData()` now carries `accountLoops` for the *seed* accounts, and
 * these fixtures replace the account list wholesale — so the loops are
 * rebuilt here against the accounts the fixture actually declares, and put
 * into whatever desk-wide state it asked for. This is the same pair of
 * functions the `setBotState` command uses; the fixture is not reaching for
 * a test-only back door into the loop map.
 */
function withLoops(base: DeskData, now: number): DeskData {
  return setAllLoops(syncLoops({ ...base, accountLoops: {} }, now), base.botState, now);
}

function desk(over: Partial<DeskData> = {}): DeskData {
  return withLoops(
    {
      ...seedDeskData(),
      providers: PROVIDERS,
      accounts: [ACCOUNT],
      strategies: [STRATEGY],
      defaults: RULES,
      activeStrategyId: STRATEGY.id,
      selectedAccountId: ACCOUNT.id,
      botState: "Running",
      simPrices: { XAUUSD: 3750 },
      ...over,
    },
    NOW,
  );
}

/** A bound desk: the state under test for everything but the regressions. */
/**
 * A bound desk: the state under test for everything but the regressions.
 *
 * `lastSeenAt` is part of what "bound and working" means from Master 03.3
 * onward: a bound desk whose engine has not checked in refuses proposals
 * before it looks at anything else. Cases that want an absent or stale
 * engine override it, and several below do.
 */
function bound(over: Partial<DeskData> = {}): DeskData {
  const base = desk(over);
  return {
    ...base,
    engine: {
      ...INITIAL_ENGINE_STATE,
      ...base.engine,
      bound: true,
      // `?? Date.now()`, not a plain default: the seed carries an engine
      // block with `lastSeenAt: null`, which would win a spread. A case
      // that names its own value still keeps it.
      lastSeenAt: base.engine?.lastSeenAt ?? Date.now(),
    },
  };
}

/**
 * A proposal that should be accepted, unless a case spoils it.
 *
 * Built against the real clock because `decideProposal` reads `Date.now()`,
 * the same as every other command in the reducer. Expiry is the one thing a
 * test cannot freeze without freezing the thing under test.
 */
function proposal(over: Partial<Proposal> = {}): Proposal {
  const now = Date.now();
  return {
    proposalId: `prop-${Math.random().toString(36).slice(2, 10)}`,
    deskId: "desk-1",
    symbol: "XAUUSD",
    direction: "long",
    entryType: "market",
    entryPrice: null,
    stopLoss: 3700,
    takeProfits: [3800],
    strategyId: "engine-strat",
    regime: "trend",
    setupScore: 0.8,
    createdAt: now,
    expiresAt: now + 60_000,
    ...over,
  };
}

function send(data: DeskData, p: Proposal, deskId: string | null = "desk-1") {
  return decideProposal(data, {
    type: "ingestProposal",
    proposal: p,
    receivedAt: Date.now(),
    deskId,
  });
}

/* ------------------------------------------------------- acceptance */

describe("a bound desk deciding a proposal", () => {
  it("accepts a valid one and opens a simulated position", () => {
    const { result, record } = send(bound(), proposal());

    expect(record.outcome.kind).toBe("accepted");
    expect(result.data.positions).toHaveLength(1);
    expect(result.data.positions[0]!.symbol).toBe("XAUUSD");
    expect(result.data.positions[0]!.direction).toBe("long");
  });

  it("records the proposal id and the engine's own labels on the position", () => {
    const p = proposal({ proposalId: "prop-trace-01", strategyId: "alpha", regime: "range" });
    const { result } = send(bound(), p);

    const origin = result.data.positions[0]!.origin;
    expect(origin).toBeDefined();
    expect(origin!.kind).toBe("engine-proposal");
    expect(origin!.proposalId).toBe("prop-trace-01");
    expect(origin!.engineStrategyId).toBe("alpha");
    expect(origin!.regime).toBe("range");
    expect(origin!.proposedAt).toBe(p.createdAt);
  });

  it("says where the entry price came from", () => {
    // No feed configured, so the desk opened against a price it modelled. It
    // must stay distinguishable from one a venue published.
    const { result, record } = send(bound(), proposal());
    expect(record.outcome).toMatchObject({ entrySource: "sim-mid" });
    expect(result.data.positions[0]!.origin!.entrySource).toBe("sim-mid");
  });

  it("journals the fill, naming the proposal and marking it simulated", () => {
    const { result } = send(bound(), proposal({ proposalId: "prop-journal-1" }));
    const event = result.events.find((e) => e.type === "order.filled");

    expect(event).toBeDefined();
    expect(event!.details.proposalId).toBe("prop-journal-1");
    expect(event!.details.simulated).toBe(true);
    expect(event!.details.realExecution).toBe(false);
  });

  it("records the decision as the desk's last proposal", () => {
    // Deduplication moved out of this layer in Master 03.1: it is a durable,
    // atomic claim taken in the Durable Object before this function runs, and
    // it is tested in ledger.test.ts. What this layer still owes the operator
    // is a record of what it decided.
    const { result } = send(bound(), proposal({ proposalId: "prop-once" }));
    expect(engineState(result.data).last?.proposalId).toBe("prop-once");
  });
});

/* -------------------------------------------------------- refusals */

describe("a proposal the desk refuses", () => {
  const refused = (data: DeskData, p: Proposal, deskId: string | null = "desk-1") => {
    const before = data.positions.length;
    const { result, record } = send(data, p, deskId);
    expect(record.outcome.kind).toBe("rejected");
    // No NEW position, rather than an empty book: two of these cases need an
    // existing position to trigger the limit they are about.
    expect(result.data.positions).toHaveLength(before);
    return record.outcome as Extract<typeof record.outcome, { kind: "rejected" }>;
  };

  it("refuses one sent to an unbound desk", () => {
    expect(refused(desk(), proposal()).reason).toBe("desk-not-bound");
  });

  it("refuses one addressed to a different desk", () => {
    expect(refused(bound(), proposal({ deskId: "someone-else" })).reason).toBe("wrong-desk");
  });

  it("refuses one that has already expired", () => {
    const now = Date.now();
    const stale = proposal({ createdAt: now - 120_000, expiresAt: now - 1_000 });
    expect(refused(bound(), stale).reason).toBe("expired");
  });

  it("refuses one while the bot is not running", () => {
    expect(refused(bound({ botState: "Paused" }), proposal()).reason).toBe("bot-not-running");
  });

  it("refuses a symbol the active strategy does not trade", () => {
    // Well-formed, and a symbol the desk prices. The strategy simply does not
    // trade it, and the engine does not get to widen the strategy's scope.
    const p = proposal({ symbol: "EURUSD", stopLoss: 1.0, takeProfits: [1.2] });
    expect(refused(bound(), p).reason).toBe("symbol-not-in-strategy");
  });

  it("refuses when the selected account is not eligible for automation", () => {
    const data = bound({ accounts: [{ ...ACCOUNT, automationEnabled: false }] });
    expect(refused(data, proposal()).reason).toBe("no-eligible-account");
  });

  it("does not quietly trade an account the operator never assigned", () => {
    /**
     * The no-fallback rule, restated for Phase A4.
     *
     * Before A4 a proposal landed on `selectedAccountId` or nowhere, and
     * this test proved the "or nowhere" half by making the selected account
     * ineligible while a second eligible account sat beside it. A4 §4
     * replaces the selection with the stored assignment set, so the test
     * has to prove the same property against the thing that decides now:
     * an account the operator did not assign is never traded, however
     * eligible it is and however badly the assigned ones are doing.
     *
     * `acc-2` here is enabled, connected, eligible and running. It is also
     * assigned to nothing, so it must stay flat.
     */
    const other: BrokerAccount = { ...ACCOUNT, id: "acc-2", label: "Other" };
    const data = bound({
      accounts: [{ ...ACCOUNT, automationEnabled: false }, other],
      strategies: [{ ...STRATEGY, accountIds: ["acc-1"] }],
    });
    // `automationEnabled: false` is refused by the gate's own eligibility
    // predicate, before the A2 evidence check, so the reason is the same one
    // this test asserted before A4 — and it is now reached because `acc-2`
    // is not a destination at all, rather than because it was not selected.
    expect(refused(data, proposal()).reason).toBe("no-eligible-account");
  });

  it("refuses an assigned account on its own merits, without reaching for another", () => {
    /**
     * Two assigned accounts, one of them ineligible.
     *
     * A4 §4 gives each assigned account its own independent decision, so
     * the eligible one trades and the ineligible one is refused — and the
     * refusal appears against *that account*, not swallowed by the other's
     * acceptance. What must not happen, and is asserted here, is the
     * ineligible account's own position appearing because a sibling was
     * allowed to trade.
     */
    const other: BrokerAccount = { ...ACCOUNT, id: "acc-2", label: "Other" };
    const data = bound({
      accounts: [{ ...ACCOUNT, automationEnabled: false }, other],
      strategies: [{ ...STRATEGY, accountIds: ["acc-1", "acc-2"] }],
    });

    const { result, record } = send(data, proposal(), "desk-1");
    const perAccount = record.accounts ?? [];

    expect(perAccount.find((a) => a.accountId === "acc-1")?.outcome.kind).toBe("rejected");
    expect(perAccount.find((a) => a.accountId === "acc-2")?.outcome.kind).toBe("accepted");
    // Nothing opened on the account that was refused.
    expect(result.data.positions.filter((x) => x.accountId === "acc-1")).toHaveLength(0);
  });

  it("refuses when the account is not connected", () => {
    const data = bound({ accounts: [{ ...ACCOUNT, status: "Disconnected" }] });
    expect(refused(data, proposal()).reason).toBe("account-not-connected");
  });

  it("refuses a stop on the wrong side of the entry", () => {
    expect(refused(bound(), proposal({ stopLoss: 3800 })).reason).toBe("stop-on-wrong-side");
  });

  it("refuses a short whose stop is below its entry", () => {
    const p = proposal({ direction: "short", stopLoss: 3700, takeProfits: [3600] });
    expect(refused(bound(), p).reason).toBe("stop-on-wrong-side");
  });

  it("refuses a take-profit on the wrong side of the entry", () => {
    expect(refused(bound(), proposal({ takeProfits: [3700] })).reason).toBe(
      "invalid-take-profit",
    );
  });

  it("refuses a market entry when the desk holds no price for the symbol", () => {
    expect(refused(bound({ simPrices: {} }), proposal()).reason).toBe("no-quote");
  });

  it("refuses a limit entry that names no price", () => {
    const p = proposal({ entryType: "limit", entryPrice: null });
    expect(refused(bound(), p).reason).toBe("no-quote");
  });

  it("refuses when an existing risk limit blocks the entry", () => {
    // One position already open against a one-position ceiling.
    const data = bound({
      positions: [POSITION],
      defaults: { ...RULES, maxOpenPositions: 1 },
    });
    expect(refused(data, proposal()).reason).toBe("risk-blocked");
  });

  it("refuses when a circuit breaker has halted the account", () => {
    // Two simulated losses in a row against a two-loss breaker. The halt is
    // the desk's existing rule; what is pinned here is that a proposal does
    // not get past it just because it arrived authenticated.
    const loss = (id: string, closedAt: number) => ({
      id,
      ticket: `T-${id}`,
      accountId: "acc-1",
      symbol: "XAUUSD",
      direction: "long" as const,
      lots: 0.5,
      entryPrice: 3750,
      exitPrice: 3740,
      openedAt: new Date(closedAt - 60_000).toISOString(),
      closedAt: new Date(closedAt).toISOString(),
      pnl: -50,
      rMultiple: -1,
      strategyId: "str-1",
      exitReason: "Stop loss" as const,
    });
    const now = Date.now();
    const data = bound({
      defaults: { ...RULES, maxConsecutiveLosses: 2 },
      closedTrades: [loss("a", now - 120_000), loss("b", now - 60_000)],
    });
    expect(refused(data, proposal()).reason).toBe("limit-halt");
  });

  it("writes a journal row naming the proposal and the reason", () => {
    const { result } = send(desk(), proposal({ proposalId: "prop-refused-1" }));
    const event = result.events.find((e) => e.type === "engine.proposal-rejected");

    expect(event).toBeDefined();
    expect(event!.details.proposalId).toBe("prop-refused-1");
    expect(event!.details.reason).toBe("desk-not-bound");
    expect(event!.severity).toBe("warning");
  });

  it("records a refusal as the last proposal too", () => {
    const { result } = send(desk(), proposal({ proposalId: "prop-refused-2" }));
    expect(engineState(result.data).last?.proposalId).toBe("prop-refused-2");
    expect(engineState(result.data).last?.outcome.kind).toBe("rejected");
  });
});

/* ------------------------------------------------------ duplicates */

/*
 * Duplicate handling used to live here, against a 200-entry array inside the
 * desk's state. Master 03.1 replaced that with a durable per-proposal ledger
 * and an atomic claim in the Durable Object, so the cases moved with it:
 * ledger.test.ts covers replay, conflict, concurrency, restart and retention.
 *
 * Nothing was dropped. What changed is that those tests now exercise the
 * mechanism that actually decides, rather than one this layer no longer owns.
 */

/* ------------------------------------------------- market entries */

describe("resolving a market entry", () => {
  const withFeed = (data: DeskData, over: Partial<{ bid: number; ask: number; quotedAt: number; tradeable: boolean }>) => ({
    ...data,
    feed: {
      status: "live" as const,
      source: "test",
      fetchedAt: Date.now(),
      unsupported: [],
      failure: null,
      quotes: {
        XAUUSD: {
          symbol: "XAUUSD",
          instrument: "XAU_USD",
          // 0.20 price units is 20 points at XAUUSD's 0.01 point. The
          // first draft of this fixture used 2.0, which is ten times the
          // typical spread, and the desk refused every proposal on a spread
          // cap — correctly, and for a reason that had nothing to do with
          // what these cases are about.
          bid: 3749.9,
          ask: 3750.1,
          mid: 3750,
          spread: 0.2,
          quotedAt: Date.now(),
          tradeable: true,
          ...over,
        },
      },
    },
  });

  it("buys at the ask", () => {
    const { record } = send(withFeed(bound(), {}), proposal({ direction: "long" }));
    // 3750.10 and the assumed five points of slippage.
    expect(record.outcome).toMatchObject({ entryPrice: 3750.15, entrySource: "quote-ask" });
  });

  it("sells at the bid", () => {
    const p = proposal({ direction: "short", stopLoss: 3800, takeProfits: [3700] });
    const { record } = send(withFeed(bound(), {}), p);
    expect(record.outcome).toMatchObject({ entryPrice: 3749.85, entrySource: "quote-bid" });
  });

  it("refuses a quote that is too old", () => {
    const stale = withFeed(bound(), { quotedAt: Date.now() - 60_000 });
    const { record } = send(stale, proposal());
    expect(record.outcome).toMatchObject({ reason: "stale-quote" });
  });

  it("refuses a symbol the venue says is not tradeable", () => {
    const shut = withFeed(bound(), { tradeable: false });
    const { record } = send(shut, proposal());
    expect(record.outcome).toMatchObject({ reason: "untradeable-quote" });
  });

  // Until Master 04H a limit filled at its own price wherever the market was.
  it("refuses a limit or stop the market is not at, and opens nothing", () => {
    for (const p of [
      proposal({ entryType: "limit", entryPrice: 3740, stopLoss: 3700 }),
      proposal({ entryType: "stop", entryPrice: 3760, stopLoss: 3700 }),
      proposal({ entryType: "limit", entryPrice: 3760, direction: "short", stopLoss: 3800, takeProfits: [3700] }),
    ]) {
      const { record, result } = send(withFeed(bound(), {}), p);
      expect(record.outcome).toMatchObject({ reason: "price-not-reached" });
      expect(result.data.positions).toHaveLength(0);
    }
  });

  it("fills a limit the market has reached at the quote, never worse than the limit", () => {
    const at = (entryPrice: number) =>
      send(withFeed(bound(), {}), proposal({ entryType: "limit", entryPrice, stopLoss: 3700 })).record.outcome;
    expect(at(3755)).toMatchObject({ entryPrice: 3750.15, entrySource: "quote-ask" });
    expect(at(3750.12)).toMatchObject({ entryPrice: 3750.12 });
    // The record shows the two points it was charged, not the five assumed.
    const { result } = send(withFeed(bound(), {}), proposal({ entryType: "limit", entryPrice: 3750.12, stopLoss: 3700 }));
    expect(result.data.positions[0].entryFill).toMatchObject({ level: 3750.12, ask: 3750.1, slippagePoints: 2 });
  });

  it("does not open on a modelled price while the feed is failing", () => {
    const data = withFeed(bound(), {});
    const down = { ...data, feed: { ...data.feed, status: "stale" as const, failure: "unavailable" as const } };
    for (const p of [proposal(), proposal({ entryType: "limit", entryPrice: 3740, stopLoss: 3700 })]) {
      const { record, result } = send(down as DeskData, p);
      expect(record.outcome).toMatchObject({ reason: "no-quote", control: "market-data-unavailable" });
      expect(result.data.positions).toHaveLength(0);
    }
  });

  it("checks the stop against the resolved price, not the proposal's own", () => {
    // A market proposal carries no entry price, so the edge validator could
    // only ever check the stop against nothing. 3760 is above the ask.
    const p = proposal({ stopLoss: 3760 });
    const { record } = send(withFeed(bound(), {}), p);
    expect(record.outcome).toMatchObject({ reason: "stop-on-wrong-side" });
  });
});

/* --------------------------------------------- binding and status */

describe("binding", () => {
  it("starts unbound, and an existing desk with no engine field reads as unbound", () => {
    const legacy = desk();
    delete (legacy as Partial<DeskData>).engine;
    expect(engineState(legacy).bound).toBe(false);
  });

  it("binds and unbinds through an operator command", () => {
    const on = applyCommand(desk(), { type: "setEngineBinding", bound: true });
    expect(engineState(on.data).bound).toBe(true);
    expect(engineState(on.data).boundAt).not.toBeNull();

    const off = applyCommand(on.data, { type: "setEngineBinding", bound: false });
    expect(engineState(off.data).bound).toBe(false);
  });

  it("journals a binding change", () => {
    const on = applyCommand(desk(), { type: "setEngineBinding", bound: true });
    expect(on.events.map((e) => e.type)).toContain("engine.binding-changed");
  });

  it("does nothing when the binding is already what was asked for", () => {
    const on = applyCommand(desk(), { type: "setEngineBinding", bound: true });
    const again = applyCommand(on.data, { type: "setEngineBinding", bound: true });
    expect(again.events).toHaveLength(0);
    expect(again.data).toBe(on.data);
  });

  it("records an agent check-in without binding anything", () => {
    // The one thing an agent can write. It must not be a way in.
    const seen = applyCommand(desk(), { type: "recordEngineSeen", at: NOW });
    expect(engineState(seen.data).lastSeenAt).toBe(NOW);
    expect(engineState(seen.data).bound).toBe(false);
  });
});

describe("connectivity", () => {
  it("reads a desk that has never been contacted", () => {
    expect(connectivity(INITIAL_ENGINE_STATE, NOW)).toBe("never-seen");
  });

  it("moves through connected, stale and absent", () => {
    const at = (secondsAgo: number) => ({ ...INITIAL_ENGINE_STATE, lastSeenAt: NOW - secondsAgo * 1000 });
    expect(connectivity(at(30), NOW)).toBe("connected");
    expect(connectivity(at(119), NOW)).toBe("connected");
    expect(connectivity(at(121), NOW)).toBe("stale");
    expect(connectivity(at(241), NOW)).toBe("absent");
  });

  it("names a reason for each of them", () => {
    const at = (secondsAgo: number | null) => ({
      ...INITIAL_ENGINE_STATE,
      lastSeenAt: secondsAgo === null ? null : NOW - secondsAgo * 1000,
    });
    expect(degradedReason(at(null), NOW)).toBe("engine-never-seen");
    expect(degradedReason(at(30), NOW)).toBe("no-proposal");
    expect(degradedReason(at(150), NOW)).toBe("engine-stale");
    expect(degradedReason(at(600), NOW)).toBe("engine-absent");
  });
});

/**
 * One classification, for the panel and for the gate.
 *
 * Master 03.3 left two readings of the same heartbeat: `engineFresh`
 * refused an unreadable one, while `connectivity` pushed it through
 * arithmetic that could call it connected -- `(now - Infinity)` is hugely
 * negative, so an infinity passed the "within 120 seconds" test. An
 * operator's panel saying "connected" beside a desk refusing proposals
 * because it is not would be worse than either answer on its own.
 *
 * Every case below is pinned against a fixed clock. Two independent
 * `Date.now()` readings are a millisecond apart often enough to make a
 * boundary assertion flaky, and a boundary that is only usually right is not
 * a boundary.
 */
describe("a heartbeat the desk cannot read", () => {
  const STALE_MS = ENGINE_STALE_SECONDS * 1000;
  const state = (lastSeenAt: unknown) =>
    ({ ...INITIAL_ENGINE_STATE, bound: true, lastSeenAt }) as DeskEngineState;

  it.each([
    ["no heartbeat recorded", null, "never-seen"],
    ["NaN", Number.NaN, "never-seen"],
    ["Infinity", Number.POSITIVE_INFINITY, "never-seen"],
    ["-Infinity", Number.NEGATIVE_INFINITY, "never-seen"],
    ["a string from a bad migration", "1764000000000", "never-seen"],
    ["undefined", undefined, "never-seen"],
    ["a timestamp past the future window", NOW + STALE_MS + 1, "absent"],
  ])("classifies %s as %s", (_label, value, expected) => {
    expect(connectivity(state(value), NOW)).toBe(expected);
  });

  it.each([
    ["just inside the future window", NOW + STALE_MS - 1, "connected"],
    ["exactly at the connected threshold", NOW - STALE_MS, "connected"],
    ["one millisecond past it", NOW - STALE_MS - 1, "stale"],
    ["exactly at the stale threshold", NOW - STALE_MS * 2, "stale"],
    ["one millisecond past that", NOW - STALE_MS * 2 - 1, "absent"],
    ["a fresh check-in", NOW - 1_000, "connected"],
  ])("classifies %s as %s", (_label, value, expected) => {
    expect(connectivity(state(value), NOW)).toBe(expected);
  });

  it("will not judge anything against a clock it cannot read", () => {
    for (const clock of [Number.NaN, Number.POSITIVE_INFINITY, undefined as unknown as number]) {
      expect(connectivity(state(NOW), clock)).toBe("absent");
      expect(engineFresh(state(NOW), clock)).toBe(false);
    }
  });

  it("gives the gate and the panel the same answer, case for case", () => {
    const values = [
      null,
      Number.NaN,
      Number.POSITIVE_INFINITY,
      Number.NEGATIVE_INFINITY,
      "1764000000000",
      undefined,
      NOW + STALE_MS + 1,
      NOW + STALE_MS - 1,
      NOW - STALE_MS,
      NOW - STALE_MS - 1,
      NOW - STALE_MS * 2 - 1,
      NOW - 1_000,
    ];
    for (const value of values) {
      const s = state(value);
      expect(engineFresh(s, NOW)).toBe(connectivity(s, NOW) === "connected");
    }
  });

  it("tells the operator an unreadable heartbeat is a desk that has not been contacted", () => {
    expect(degradedReason(state(Number.POSITIVE_INFINITY), NOW)).toBe("engine-never-seen");
    expect(degradedReason(state(NOW + STALE_MS + 1), NOW)).toBe("engine-absent");
  });
});

/* ------------------------------------------------ the advance loop */

describe("the advance loop", () => {
  it("A: an unbound desk still runs the built-in generator", () => {
    // The regression that matters most. This is the existing product, and it
    // is what a bad deploy would silently take away from every operator who
    // never asked for an engine.
    const stepped = advance(desk(), NOW, ALWAYS);
    expect(stepped.data.positions.length).toBeGreaterThan(0);
    expect(stepped.data.positions[0]!.origin).toBeUndefined();
  });

  it("A: an unbound desk still declines when there is no setup", () => {
    const stepped = advance(desk(), NOW, NEVER, "flat");
    expect(stepped.data.positions).toHaveLength(0);
  });

  it("B: a bound desk opens a position from a proposal", () => {
    const { result } = send(bound(), proposal());
    expect(result.data.positions).toHaveLength(1);
    expect(result.data.positions[0]!.origin!.kind).toBe("engine-proposal");
  });

  it("C: a bound desk opens nothing on a tick, whatever the candles say", () => {
    // The tick is given a genuine setup. A bound desk must still open
    // nothing, because it must not reach the entry rules at all.
    const stepped = advance(bound(), NOW, ALWAYS);
    expect(stepped.data.positions).toHaveLength(0);
  });

  it("C: a bound desk does not consume the generator's cooldowns either", () => {
    // Not merely discarding the generator's answer. If a bound desk called it
    // and threw the result away, the frequency counters and cooldown would
    // still have been spent, and a proposal arriving a moment later would be
    // refused by a limit an unused signal had just spent.
    const data = bound();
    const stepped = advance(data, NOW, ALWAYS);
    const { record } = send(stepped.data, proposal());
    expect(record.outcome.kind).toBe("accepted");
  });

  it("D: a stale proposal opens nothing and is journalled", () => {
    const now = Date.now();
    const { result } = send(bound(), proposal({ createdAt: now - 120_000, expiresAt: now - 1 }));
    expect(result.data.positions).toHaveLength(0);
    expect(result.events.map((e) => e.type)).toContain("engine.proposal-rejected");
  });

  it("E: one degraded episode writes one journal row, not one per tick", () => {
    // At 2.5 seconds a tick, the naive version buries the journal inside an
    // afternoon. 40 ticks is 100 seconds of a desk sitting there.
    let data = bound();
    let rows = 0;
    for (let i = 0; i < 40; i += 1) {
      const stepped = advance(data, NOW + i * 2500, NEVER);
      rows += stepped.events.filter((e) => e.type === "engine.degraded").length;
      data = stepped.data;
    }
    expect(rows).toBe(1);
  });

  it("E: a materially different reason starts a new episode", () => {
    let data = bound({ engine: { ...INITIAL_ENGINE_STATE, bound: true, lastSeenAt: NOW } });
    const first = advance(data, NOW, NEVER);
    expect(first.events.filter((e) => e.type === "engine.degraded")).toHaveLength(1);
    data = first.data;

    // Same reason a moment later: silence.
    const quiet = advance(data, NOW + 2500, NEVER);
    expect(quiet.events.filter((e) => e.type === "engine.degraded")).toHaveLength(0);

    // The engine falls out of contact: a different reason, so it is said.
    const later = advance(quiet.data, NOW + 200_000, NEVER);
    expect(later.events.filter((e) => e.type === "engine.degraded")).toHaveLength(1);
  });

  it("E: the episode survives a restart", () => {
    // The flag is desk state, not a module variable, so an evicted and
    // rebuilt Durable Object does not start the episode again.
    const first = advance(bound(), NOW, NEVER);
    expect(first.events.filter((e) => e.type === "engine.degraded")).toHaveLength(1);

    const rebuilt: DeskData = JSON.parse(JSON.stringify(first.data));
    const after = advance(rebuilt, NOW + 2500, NEVER);
    expect(after.events.filter((e) => e.type === "engine.degraded")).toHaveLength(0);
  });

  it("E: an accepted proposal ends the episode, so the next outage is said again", () => {
    const degraded = advance(bound(), NOW, NEVER);
    expect(engineState(degraded.data).degraded).not.toBeNull();

    const accepted = send(degraded.data, proposal()).result.data;
    expect(engineState(accepted).degraded).toBeNull();

    const again = advance(accepted, NOW + 5000, NEVER);
    expect(again.events.filter((e) => e.type === "engine.degraded")).toHaveLength(1);
  });

  it("F: a restart preserves the desk's own engine state", () => {
    // The duplicate half of this case is now ledger.test.ts, which models the
    // storage the claim actually lives in. What belongs here is that the rest
    // of the engine state survives the same round trip.
    const p = proposal({ proposalId: "prop-restart-2" });
    const opened = send(bound(), p).result.data;
    const rebuilt: DeskData = JSON.parse(JSON.stringify(opened));

    expect(engineState(rebuilt).bound).toBe(true);
    expect(engineState(rebuilt).last?.proposalId).toBe("prop-restart-2");
    expect(rebuilt.positions).toHaveLength(1);
  });

  it("G: a bound desk with an absent engine still manages its open positions", () => {
    // The whole point of the degraded mode. A disconnected engine stops new
    // entries; it does not abandon the book.
    const data = bound({
      positions: [{ ...POSITION, stopLoss: 3749 }],
      simPrices: { XAUUSD: 3740 },
    });

    const stepped = advance(data, NOW + 600_000, NEVER);

    // The stop was behind the price, so the position closed rather than
    // sitting there untouched while the engine was away.
    expect(stepped.data.positions).toHaveLength(0);
    expect(stepped.data.closedTrades.length).toBeGreaterThan(0);
  });

  it("G: an unbound desk's positions are managed identically", () => {
    const data = desk({ positions: [{ ...POSITION, stopLoss: 3749 }], simPrices: { XAUUSD: 3740 } });
    const stepped = advance(data, NOW, NEVER, "flat");
    expect(stepped.data.positions).toHaveLength(0);
  });

  it("does not journal a degraded episode for an unbound desk", () => {
    const stepped = advance(desk(), NOW, NEVER);
    expect(stepped.events.filter((e) => e.type === "engine.degraded")).toHaveLength(0);
  });

  it("does not journal a degraded episode while the bot is paused", () => {
    // A paused desk is not degraded, it is paused. Saying otherwise would
    // report a problem the operator created on purpose.
    const stepped = advance(bound({ botState: "Paused" }), NOW, NEVER);
    expect(stepped.events.filter((e) => e.type === "engine.degraded")).toHaveLength(0);
  });
});

/* ------------------------------------------------------ desk lookup */

describe("deskExists", () => {
  const db = (rows: Record<string, unknown>) => ({
    prepare: (_query: string) => ({
      bind: (...values: unknown[]) => ({
        first: async <T,>(): Promise<T | null> =>
          (rows[String(values[0])] as T | undefined) ?? null,
      }),
    }),
  });

  it("finds a real operator", async () => {
    expect(await deskExists(db({ "user-1": { present: 1 } }), "user-1")).toBe(true);
  });

  it("refuses an id nobody owns", async () => {
    expect(await deskExists(db({}), "invented")).toBe(false);
  });

  it("refuses an empty or oversized id without asking the database", async () => {
    // `idFromName` is total: it returns an id for any string, and fetching
    // that stub creates a Durable Object. An agent must not be able to mint
    // storage by varying the id it claims.
    let asked = 0;
    const counting = {
      prepare: (_q: string) => {
        asked += 1;
        return { bind: () => ({ first: async () => null }) };
      },
    };
    expect(await deskExists(counting, "")).toBe(false);
    expect(await deskExists(counting, "x".repeat(65))).toBe(false);
    expect(asked).toBe(0);
  });
});

/* ------------------------------------------- Master 03.3: connectivity */

/**
 * The desk will not act on an engine that is not there.
 *
 * Before Master 03.3 a bound desk admitted a well-formed proposal whatever it
 * thought of its engine's connectivity. Nothing exploited that — a stopped
 * agent sends nothing, and a bound desk never runs the generator — so the
 * guarantee held by circumstance rather than by enforcement. These pin the
 * enforcement.
 *
 * The thresholds are the desk's own, from `connectivity()`. There is no
 * second definition of "connected" anywhere in this file, and that is the
 * point of `engineFresh` delegating to it.
 */
describe("a bound desk whose engine is not checking in", () => {
  const STALE_MS = ENGINE_STALE_SECONDS * 1000;

  /**
   * A bound desk that last heard from its engine `agoMs` ago, or never.
   *
   * Built from `desk()` rather than `bound()` on purpose: `bound()` fills in
   * a fresh `lastSeenAt` for the cases that just want a working desk, and
   * every case here is about not having one.
   */
  const seen = (agoMs: number | null, over: Partial<DeskData> = {}): DeskData => ({
    ...desk(over),
    engine: {
      ...INITIAL_ENGINE_STATE,
      bound: true,
      lastSeenAt: agoMs === null ? null : Date.now() - agoMs,
    },
  });

  const outcome = (data: DeskData, p: Proposal = proposal()) => {
    const { record, result } = send(data, p);
    return { outcome: record.outcome, positions: result.data.positions, result, record };
  };

  it("accepts a proposal while the engine is connected", () => {
    const { outcome: o, positions } = outcome(seen(0));
    expect(o.kind).toBe("accepted");
    expect(positions).toHaveLength(1);
  });

  it("puts the boundary exactly where connectivity() puts it", () => {
    // Asked of `engineFresh` with an injected clock rather than through a
    // decision, because `decideProposal` reads the real `Date.now()` and a
    // millisecond of test runtime would decide this either way. The boundary
    // is inclusive; a later "tidy-up" to `<` has to argue with this.
    const now = Date.UTC(2026, 5, 1, 9, 0, 0);
    const at = (ago: number) => engineFresh(
      { ...INITIAL_ENGINE_STATE, bound: true, lastSeenAt: now - ago }, now);

    expect(at(0)).toBe(true);
    expect(at(STALE_MS - 1)).toBe(true);
    expect(at(STALE_MS)).toBe(true);
    expect(at(STALE_MS + 1)).toBe(false);
    expect(at(STALE_MS * 2 + 1)).toBe(false);
  });

  it("still accepts well inside the connected window", () => {
    expect(outcome(seen(STALE_MS - 10_000)).outcome.kind).toBe("accepted");
  });

  it("refuses one millisecond later", () => {
    const o = outcome(seen(STALE_MS + 1)).outcome;
    expect(o.kind).toBe("rejected");
    expect(o.kind === "rejected" && o.reason).toBe("engine-not-connected");
    expect(o.kind === "rejected" && o.control).toBe("stale");
  });

  it("refuses while the engine is absent", () => {
    const o = outcome(seen(STALE_MS * 2 + 1)).outcome;
    expect(o.kind === "rejected" && o.reason).toBe("engine-not-connected");
    expect(o.kind === "rejected" && o.control).toBe("absent");
  });

  it("refuses when the engine has never checked in", () => {
    const o = outcome(seen(null)).outcome;
    expect(o.kind === "rejected" && o.reason).toBe("engine-not-connected");
    expect(o.kind === "rejected" && o.control).toBe("never-seen");
  });

  it("opens nothing in any of those cases", () => {
    for (const ago of [STALE_MS + 1, STALE_MS * 2 + 1, null]) {
      expect(outcome(seen(ago)).positions).toHaveLength(0);
    }
  });

  /* --- failing closed ------------------------------------------------ */

  it.each([
    ["NaN", Number.NaN],
    ["Infinity", Number.POSITIVE_INFINITY],
    ["-Infinity", Number.NEGATIVE_INFINITY],
    ["a string from a bad migration", "1764000000000" as unknown as number],
    ["undefined", undefined as unknown as number],
  ])("fails closed when lastSeenAt is %s", (_label, value) => {
    const data: DeskData = {
      ...desk(),
      engine: { ...INITIAL_ENGINE_STATE, bound: true, lastSeenAt: value },
    };
    const o = outcome(data).outcome;
    expect(o.kind === "rejected" && o.reason).toBe("engine-not-connected");
  });

  it("fails closed on a timestamp from the future", () => {
    // The desk writes this from its own clock. One ahead of now by more than
    // a whole window is either a clock that jumped or a value from somewhere
    // it should not have come from, and neither is evidence of contact.
    const data = seen(-(STALE_MS + 60_000));
    expect(outcome(data).outcome.kind).toBe("rejected");
  });

  it("fails closed when the desk has no engine block at all", () => {
    const data: DeskData = { ...desk(), engine: { ...INITIAL_ENGINE_STATE, bound: true } };
    expect(outcome(data).outcome.kind).toBe("rejected");
  });

  /* --- the proposal cannot vouch for itself -------------------------- */

  it("ignores the proposal's own timestamps", () => {
    // Every clock in the payload says "now". None of them is contact.
    const now = Date.now();
    const p = proposal({ createdAt: now, expiresAt: now + 600_000 });
    expect(outcome(seen(STALE_MS * 3), p).outcome.kind).toBe("rejected");
  });

  it("ignores anything extra the sender attaches", () => {
    const p = {
      ...proposal(),
      lastSeenAt: Date.now(),
      connectivity: "connected",
      engine: { lastSeenAt: Date.now() },
    } as unknown as Proposal;
    expect(outcome(seen(null), p).outcome.kind).toBe("rejected");
  });

  it("does not let a proposal refresh the heartbeat it is judged against", () => {
    // The one way a gate like this dies: the thing being gated updates the
    // state the gate reads. Contact is recorded by `recordEngineSeen`, which
    // only the authenticated poll route sends.
    const before = seen(STALE_MS * 3);
    const after = outcome(before).result.data;
    expect(engineState(after).lastSeenAt).toBe(engineState(before).lastSeenAt);

    // The same desk value twice, not two calls to `seen(0)`: those are a
    // millisecond apart and would compare two different clocks rather than
    // the one thing under test.
    const connected = seen(0);
    const accepted = outcome(connected).result.data;
    expect(engineState(accepted).lastSeenAt).toBe(engineState(connected).lastSeenAt);
  });

  it("an accepted proposal does not extend the window for the next one", () => {
    const data = seen(STALE_MS);
    const first = outcome(data);
    expect(first.outcome.kind).toBe("accepted");
    // The same state, a moment past the window. The acceptance above wrote
    // no contact, so this one is refused.
    const later = outcome(seen(STALE_MS + 1));
    expect(later.outcome.kind).toBe("rejected");
  });

  /* --- concurrency around the threshold ------------------------------ */

  it("refuses both of two proposals that arrive together past the threshold", () => {
    // Two copies decided against the same persisted state: whatever order a
    // Durable Object delivers them in, each reads the same `lastSeenAt` and
    // each asks the same question. There is no interleaving that admits one.
    const data = seen(STALE_MS + 1);
    const a = outcome(data, proposal({ proposalId: "prop-race-a" }));
    const b = outcome(data, proposal({ proposalId: "prop-race-b" }));
    expect(a.outcome.kind).toBe("rejected");
    expect(b.outcome.kind).toBe("rejected");
    expect(a.positions).toHaveLength(0);
    expect(b.positions).toHaveLength(0);
  });

  it("decides each proposal against the clock at its own decision time", () => {
    // One inside the window, one outside it, from the same desk state. The
    // gate is not consulted once and cached. Margins rather than exact
    // boundaries: the boundary itself is pinned above, with a fixed clock.
    expect(outcome(seen(STALE_MS - 10_000)).outcome.kind).toBe("accepted");
    expect(outcome(seen(STALE_MS + 10_000)).outcome.kind).toBe("rejected");
  });

  it("refuses a proposal whose engine went quiet while it was in flight", () => {
    // Sent while connected, decided after the window closed. The desk reads
    // the clock when it decides, not when the agent says it sent.
    const sentAt = Date.now();
    const p = proposal({ createdAt: sentAt, expiresAt: sentAt + 600_000 });
    expect(outcome(seen(STALE_MS + 5_000), p).outcome.kind).toBe("rejected");
  });

  /* --- the journal says it once -------------------------------------- */

  it("journals the first refusal of an outage", () => {
    const { result } = send(seen(STALE_MS * 3), proposal());
    const events = result.events.filter((e) => e.type === "engine.proposal-rejected");
    expect(events).toHaveLength(1);
    expect(events[0]!.details?.reason).toBe("engine-not-connected");
  });

  it("does not journal the second, third or fourth", () => {
    let data = seen(STALE_MS * 3);
    let written = 0;
    for (let i = 0; i < 4; i += 1) {
      const { result } = send(data, proposal({ proposalId: `prop-outage-${i}` }));
      written += result.events.filter((e) => e.type === "engine.proposal-rejected").length;
      data = result.data;
    }
    expect(written).toBe(1);
  });

  it("records every one of them even when it writes nothing down", () => {
    // Suppressing a duplicate line is not the same as losing a decision.
    let data = seen(STALE_MS * 3);
    for (const id of ["prop-q-1", "prop-q-2"]) {
      const { result, record } = send(data, proposal({ proposalId: id }));
      expect(record.outcome.kind).toBe("rejected");
      data = result.data;
      expect(engineState(data).last?.proposalId).toBe(id);
    }
  });

  it("speaks again after something else happens", () => {
    let data = seen(STALE_MS * 3);
    data = send(data, proposal({ proposalId: "prop-s-1" })).result.data;

    // A different refusal, from a connected engine.
    data = { ...data, engine: { ...engineState(data), lastSeenAt: Date.now() } };
    data = send(data, proposal({ proposalId: "prop-s-2", symbol: "EURUSD",
                                stopLoss: 1.0, takeProfits: [1.2] })).result.data;

    // Then the outage again: a new episode, and worth saying.
    data = { ...data, engine: { ...engineState(data), lastSeenAt: Date.now() - STALE_MS * 3 } };
    const { result } = send(data, proposal({ proposalId: "prop-s-3" }));
    expect(result.events.filter((e) => e.type === "engine.proposal-rejected")).toHaveLength(1);
  });

  it("keeps a repeated proposal id idempotent through an outage", () => {
    // The ledger decides duplicates in the Durable Object, above this layer.
    // What this pins is that a connectivity refusal is a real decision with a
    // real record, so the ledger has something to replay.
    const data = seen(STALE_MS * 3);
    const p = proposal({ proposalId: "prop-same-id" });
    const first = send(data, p);
    expect(first.record.proposalId).toBe("prop-same-id");
    expect(first.record.outcome.kind).toBe("rejected");
    expect(engineState(first.result.data).last?.proposalId).toBe("prop-same-id");
  });

  /* --- the book keeps being managed ---------------------------------- */

  it("keeps managing open positions while the engine is away", () => {
    const data = seen(STALE_MS * 3, { positions: [POSITION] });
    const stepped = advance(data, NOW, ALWAYS);

    expect(stepped.data.positions).toHaveLength(1);
    expect(stepped.data.lastHeartbeat).toBe(NOW);
    // Marked against the tick's prices, not frozen where the outage found it.
    expect(stepped.data.positions[0]!.currentPrice).toBeGreaterThan(0);
  });

  it("opens nothing of its own while the engine is away", () => {
    // The guarantee that was circumstantial before: a bound desk does not
    // fall back to the generator, and now it also refuses proposals.
    const data = seen(STALE_MS * 3);
    const stepped = advance(data, NOW, ALWAYS);
    expect(stepped.data.positions).toHaveLength(0);
  });

  it("takes proposals again once the desk itself records a fresh check-in", () => {
    let data = seen(STALE_MS * 3);
    expect(outcome(data).outcome.kind).toBe("rejected");

    // The poll route's command, which is the only way contact is recorded.
    data = applyCommand(data, { type: "recordEngineSeen", at: Date.now() }).data;
    expect(outcome(data).outcome.kind).toBe("accepted");
  });

  it("leaves an unbound desk exactly as it was", () => {
    // No engine, no contact, no gate: the product as it exists for every
    // operator who never asked for one.
    const stepped = advance(desk(), NOW, ALWAYS);
    expect(stepped.data.positions.length).toBeGreaterThan(0);
    expect(stepped.data.positions[0]!.origin).toBeUndefined();
  });
});

/* ------------------------------------- Master 03.3: which limit refused */

describe("a risk refusal naming the control that fired", () => {
  const refusal = (data: DeskData, p: Proposal = proposal()) => {
    const { record } = send(data, p);
    return record.outcome as Extract<typeof record.outcome, { kind: "rejected" }>;
  };

  it("names max-open-positions when the position ceiling is what bound", () => {
    // The rule chosen for deterministic acceptance testing: it depends on the
    // desk's own book and its own configured ceiling, and on nothing a market
    // does. One position open against a ceiling of one.
    const data = bound({ positions: [POSITION], defaults: { ...RULES, maxOpenPositions: 1 } });
    const out = refusal(data);
    expect(out.reason).toBe("risk-blocked");
    expect(out.control).toBe("max-open-positions");
  });

  it("names max-open-setups when that is what bound instead", () => {
    const data = bound({ positions: [POSITION], defaults: { ...RULES, maxOpenSetups: 1 } });
    const out = refusal(data);
    expect(out.reason).toBe("risk-blocked");
    expect(out.control).toBe("max-open-setups");
  });

  it("carries no control where the reason already says everything", () => {
    const out = refusal(bound({ botState: "Paused" }));
    expect(out.reason).toBe("bot-not-running");
    expect(out.control).toBeUndefined();
  });

  it("keeps the control out of the detail an engine is shown", () => {
    // `detail` goes back on the wire. Which of an operator's limits bound is
    // the operator's business, so the control rides on the stored record and
    // not in the sentence the agent reads.
    const data = bound({ positions: [POSITION], defaults: { ...RULES, maxOpenPositions: 1 } });
    const out = refusal(data);
    expect(out.detail).not.toContain("max-open-positions");
  });

  it("persists the control on the desk's own record of the decision", () => {
    const data = bound({ positions: [POSITION], defaults: { ...RULES, maxOpenPositions: 1 } });
    const { result } = send(data, proposal());
    const last = engineState(result.data).last;
    expect(last?.outcome.kind).toBe("rejected");
    expect(last?.outcome.kind === "rejected" && last.outcome.control).toBe("max-open-positions");
  });

  it("journals the refusal with its reason", () => {
    const data = bound({ positions: [POSITION], defaults: { ...RULES, maxOpenPositions: 1 } });
    const { result } = send(data, proposal());
    const event = result.events.find((e) => e.type === "engine.proposal-rejected");
    expect(event).toBeDefined();
    expect(event!.details?.reason).toBe("risk-blocked");
  });

  /* --- Master 03.3.1: the journal names it too ----------------------- */

  it("journals which limit fired, so the operator's own record says", () => {
    // The journal is read back through the operator's authenticated session.
    // `risk-blocked` alone would leave their record unable to answer the one
    // question it exists to answer: which of my limits refused this.
    const data = bound({ positions: [POSITION], defaults: { ...RULES, maxOpenPositions: 1 } });
    const { result, record } = send(data, proposal());
    const event = result.events.find((e) => e.type === "engine.proposal-rejected");
    expect(event!.details?.control).toBe("max-open-positions");
    expect(event!.details?.proposalId).toBe(record.proposalId);
    expect(event!.severity).toBe("warning");
  });

  it("writes exactly one journal event for one refused proposal", () => {
    const data = bound({ positions: [POSITION], defaults: { ...RULES, maxOpenPositions: 1 } });
    const { result } = send(data, proposal());
    const rejections = result.events.filter((e) => e.type === "engine.proposal-rejected");
    expect(rejections).toHaveLength(1);
    expect(result.data.positions).toHaveLength(1);
  });

  it("leaves the control off a refusal no limit decided", () => {
    const { result } = send(bound({ botState: "Paused" }), proposal());
    const event = result.events.find((e) => e.type === "engine.proposal-rejected");
    expect(event!.details?.control).toBeUndefined();
  });
});

/* ------------------------- Master 03.3.1: a check-in either side of one */

describe("a check-in arriving around a proposal", () => {
  const STALE_MS = ENGINE_STALE_SECONDS * 1000;
  const away = (): DeskData => ({
    ...desk(),
    engine: { ...INITIAL_ENGINE_STATE, bound: true, lastSeenAt: Date.now() - STALE_MS * 3 },
  });

  it("admits a proposal that arrives just after a check-in", () => {
    const back = applyCommand(away(), { type: "recordEngineSeen", at: Date.now() }).data;
    const { record } = send(back, proposal());
    expect(record.outcome.kind).toBe("accepted");
  });

  it("does not undo a refusal that was already decided", () => {
    // The refusal is a fact about the moment it was decided. A check-in a
    // moment later admits the NEXT proposal; it does not retroactively make
    // this one admissible, and the stored record still says why.
    const refused = send(away(), proposal());
    expect(refused.record.outcome.kind).toBe("rejected");

    const after = applyCommand(refused.result.data, {
      type: "recordEngineSeen",
      at: Date.now(),
    }).data;

    const last = engineState(after).last;
    expect(last?.outcome.kind === "rejected" && last.outcome.reason).toBe("engine-not-connected");
    expect(after.positions).toHaveLength(0);

    const next = send(after, proposal({ proposalId: "p-after-reconnect" }));
    expect(next.record.outcome.kind).toBe("accepted");
  });

  it("does not let a proposal stand in for the check-in", () => {
    // Deciding one, accepted or refused, leaves the heartbeat exactly where
    // it found it. Only `recordEngineSeen` moves it, and only the poll route
    // sends that.
    const before = away();
    const seenBefore = engineState(before).lastSeenAt;
    const { result } = send(before, proposal());
    expect(engineState(result.data).lastSeenAt).toBe(seenBefore);
  });
});

/* ------------------------------------------- size follows the stop */

/**
 * Master 26, D1. Size came from the account's configured stop distance while
 * the position carried the proposal's, so a $50 stop on a $5 setting risked
 * ten times the limit.
 */
describe("a proposal is sized from its own stop", () => {
  // Buys at 4000.10 + 0.05 slippage = 4000.15, sells at 3999.90 - 0.05 = 3999.85.
  const sized = (rules: Partial<RiskRuleSet> = {}, account: Partial<BrokerAccount> = {}) =>
    bound({
      accounts: [{ ...ACCOUNT, ...account }],
      defaults: { ...RULES, sizingMode: "percent-risk", riskPerTrade: 1, stopLossPips: 50, ...rules },
      feed: {
        ...seedDeskData().feed, status: "live", problems: {},
        quotes: {
          XAUUSD: {
            symbol: "XAUUSD", instrument: "XAU_USD", bid: 3999.9, ask: 4000.1, mid: 4000,
            spread: 0.2, quotedAt: NOW, tradeable: true,
          },
        },
      },
    });
  const at = (data: DeskData, stopLoss: number, direction: "long" | "short" = "long") =>
    send(data, proposal({ stopLoss, direction, takeProfits: [direction === "long" ? 4200 : 3800] }));

  // 1% of 10,000 is $100. One lot is 100 oz, so lots = 100 / (distance x 100).
  it.each([
    ["long", 3999.15, 1], ["long", 3995.15, 0.2], ["long", 3950.15, 0.02],
    ["short", 4000.85, 1], ["short", 4004.85, 0.2], ["short", 4049.85, 0.02],
  ] as const)("%s with its stop at %s opens %s lots and risks 100 dollars", (direction, stop, lots) => {
    const [p] = at(sized(), stop, direction).result.data.positions;
    expect(p!.lots).toBe(lots);
    expect(Math.abs(p!.entryPrice - p!.stopLoss!) * 100 * p!.lots).toBeCloseTo(100, 6);
  });

  it("ignores the configured stop distance", () => {
    for (const stopLossPips of [5, 50, 5000])
      expect(at(sized({ stopLossPips }), 3995.15).result.data.positions[0]!.lots).toBe(0.2);
  });

  it("does the same for a fixed cash risk, and leaves a fixed lot alone", () => {
    expect(at(sized({ sizingMode: "fixed-cash", riskPerTrade: 50 }), 3990.15).result.data.positions[0]!.lots).toBe(0.05);
    expect(at(sized({ sizingMode: "fixed-lot", baseLotSize: 0.3 }), 3950.15).result.data.positions[0]!.lots).toBe(0.3);
  });

  it("rounds down, so rounding never adds risk", () => {
    // 100 / 600 = 0.1667: 0.16 risks $96, where 0.17 would risk $102.
    expect(at(sized(), 3994.15).result.data.positions[0]!.lots).toBe(0.16);
  });

  it("refuses when the smallest order would risk more than the setting", () => {
    // 1% of 400 is $4. A $5 stop risks $5 on 0.01 lots.
    const { result, record } = at(sized({}, { balance: 400, equity: 400 }), 3995.15);
    expect(record.outcome).toMatchObject({ kind: "rejected", reason: "risk-blocked", control: "size-below-minimum" });
    expect(result.data.positions).toHaveLength(0);
  });

  it("holds a tight stop's larger size to the exposure limit", () => {
    // 1 lot at 4000 on 1:500 needs $800 of margin, 8% of equity. 0.2 lots needs 1.6%.
    expect(at(sized({ maxAccountExposurePct: 5 }), 3995.15).record.outcome.kind).toBe("accepted");
    expect(at(sized({ maxAccountExposurePct: 5 }), 3999.15).record.outcome).toMatchObject({ control: "exposure-cap" });
  });

  it("refuses a stop inside the spread, which is already hit", () => {
    for (const [stop, direction] of [[4000, "long"], [3999.9, "long"], [4000, "short"], [4000.1, "short"]] as const)
      expect(at(sized(), stop, direction).record.outcome).toMatchObject({ reason: "stop-on-wrong-side", control: "stop-already-reached" });
  });
});
