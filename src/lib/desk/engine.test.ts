import { describe, expect, it } from "vitest";
import { advance, applyCommand, decideProposal, seedDeskData } from "./reduce";
import { connectivity, degradedReason, engineState, remember } from "./engine";
import { deskExists } from "../engine/desks";
import { INITIAL_ENGINE_STATE, PROCESSED_LIMIT, type Proposal } from "../engine/types";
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

const ACCOUNT: BrokerAccount = {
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
  newsBlackout: false,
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

function desk(over: Partial<DeskData> = {}): DeskData {
  return {
    ...seedDeskData(),
    accounts: [ACCOUNT],
    strategies: [STRATEGY],
    defaults: RULES,
    activeStrategyId: STRATEGY.id,
    selectedAccountId: ACCOUNT.id,
    botState: "Running",
    simPrices: { XAUUSD: 3750 },
    ...over,
  };
}

/** A bound desk: the state under test for everything but the regressions. */
function bound(over: Partial<DeskData> = {}): DeskData {
  const base = desk(over);
  return { ...base, engine: { ...INITIAL_ENGINE_STATE, ...base.engine, bound: true } };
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

  it("remembers the proposal id so it cannot be decided twice", () => {
    const { result } = send(bound(), proposal({ proposalId: "prop-once" }));
    expect(engineState(result.data).processed).toContain("prop-once");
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

  it("does not quietly trade a different account", () => {
    // The generator falls back to any eligible account. The proposal path must
    // not: an entry on an account the operator was not looking at, under
    // limits that are not the ones on screen, is the silent choice this whole
    // design refuses to make.
    const other: BrokerAccount = { ...ACCOUNT, id: "acc-2", label: "Other" };
    const data = bound({
      accounts: [{ ...ACCOUNT, automationEnabled: false }, other],
      strategies: [{ ...STRATEGY, accountIds: ["acc-1", "acc-2"] }],
    });
    expect(refused(data, proposal()).reason).toBe("no-eligible-account");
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

  it("remembers a refused id too, so a retry cannot find a different answer", () => {
    const { result } = send(desk(), proposal({ proposalId: "prop-refused-2" }));
    expect(engineState(result.data).processed).toContain("prop-refused-2");
  });
});

/* ------------------------------------------------------ duplicates */

describe("duplicate proposals", () => {
  it("opens one position, not two, for the same proposal id", () => {
    const p = proposal({ proposalId: "prop-dup-1" });
    const first = send(bound(), p);
    expect(first.result.data.positions).toHaveLength(1);

    const second = send(first.result.data, p);
    expect(second.record.outcome).toMatchObject({ kind: "rejected", reason: "duplicate" });
    expect(second.result.data.positions).toHaveLength(1);
  });

  it("leaves the desk completely untouched on a duplicate", () => {
    const p = proposal({ proposalId: "prop-dup-2" });
    const first = send(bound(), p).result.data;
    const second = send(first, p).result;

    // Identity, not equality: a duplicate must not even rewrite state.
    expect(second.data).toBe(first);
    expect(second.events).toHaveLength(0);
  });

  it("survives the deduplication list filling up", () => {
    // A proposal old enough to have fallen off the list is also old enough to
    // be refused as expired, which is the argument the bound is chosen on.
    const state = { ...INITIAL_ENGINE_STATE, processed: [] as string[] };
    let processed = state.processed;
    for (let i = 0; i < PROCESSED_LIMIT + 50; i += 1) {
      processed = remember({ ...state, processed }, `p-${i}`);
    }
    expect(processed).toHaveLength(PROCESSED_LIMIT);
    expect(processed.at(-1)).toBe(`p-${PROCESSED_LIMIT + 49}`);
    expect(processed).not.toContain("p-0");
  });

  it("deduplicates across a restart, because the list is desk state", () => {
    const p = proposal({ proposalId: "prop-restart-1" });
    const after = send(bound(), p).result.data;

    // What a Durable Object eviction actually does: the in-memory copy is
    // dropped and the stored state is read back. Anything held only in a
    // module variable would not survive this, and the duplicate would open a
    // second position.
    const rebuilt: DeskData = JSON.parse(JSON.stringify(after));
    const second = send(rebuilt, p);

    expect(second.record.outcome).toMatchObject({ reason: "duplicate" });
    expect(second.result.data.positions).toHaveLength(1);
  });
});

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
    expect(record.outcome).toMatchObject({ entryPrice: 3750.1, entrySource: "quote-ask" });
  });

  it("sells at the bid", () => {
    const p = proposal({ direction: "short", stopLoss: 3800, takeProfits: [3700] });
    const { record } = send(withFeed(bound(), {}), p);
    expect(record.outcome).toMatchObject({ entryPrice: 3749.9, entrySource: "quote-bid" });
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

  it("takes a limit proposal at its own price", () => {
    const p = proposal({ entryType: "limit", entryPrice: 3740, stopLoss: 3700 });
    const { record } = send(withFeed(bound(), {}), p);
    expect(record.outcome).toMatchObject({ entryPrice: 3740, entrySource: "proposal" });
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

  it("A: an unbound desk still declines when its own gates say no", () => {
    const stepped = advance(desk(), NOW, NEVER);
    expect(stepped.data.positions).toHaveLength(0);
  });

  it("B: a bound desk opens a position from a proposal", () => {
    const { result } = send(bound(), proposal());
    expect(result.data.positions).toHaveLength(1);
    expect(result.data.positions[0]!.origin!.kind).toBe("engine-proposal");
  });

  it("C: a bound desk opens nothing on a tick, however lucky the dice", () => {
    // ALWAYS makes the coin flip certain. A bound desk must still open
    // nothing, because it must not reach the coin flip at all.
    const stepped = advance(bound(), NOW, ALWAYS);
    expect(stepped.data.positions).toHaveLength(0);
  });

  it("C: a bound desk does not consume the generator's cooldowns either", () => {
    // Not merely discarding the generator's answer. If a bound desk called it
    // and threw the result away, the frequency counters and cooldown would
    // still have been spent, and a proposal arriving a moment later would be
    // refused by a limit a coin flip had just used up.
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

  it("F: a restart does not let the same proposal open a second position", () => {
    const p = proposal({ proposalId: "prop-restart-2" });
    const opened = send(bound(), p).result.data;
    const rebuilt: DeskData = JSON.parse(JSON.stringify(opened));

    expect(send(rebuilt, p).result.data.positions).toHaveLength(1);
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
    const stepped = advance(data, NOW, NEVER);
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
