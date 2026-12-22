import { readFileSync } from "node:fs";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { INITIAL_ENGINE_STATE, type Proposal } from "../engine/types";
import { TEST_OPERATOR } from "../sim/admission-fixtures";
import { fingerprintConfig, type StrategyAssignmentConfig } from "../strategy/assignment";
import { book, OPEN_CONFIG, series, type Shape } from "../strategy/candle-fixtures";
import { TIMEFRAME_MS, type CandleBook, type CandleSeries } from "../strategy/market-data";
import { ACTIVE_PARAMETERS, PROPOSED_PARAMETERS } from "../strategy/parameters";
import type { RiskRuleSet, SimulatedPosition } from "../types";
import { accountFixture, assignmentFixture, PROVIDER, strategyFixture } from "./a4-fixtures";
import { admitProposal } from "./engine";
import { loopFor, setAllLoops, syncLoops } from "./loops";
import { advance, seedDeskData, wantedSeries, type EntryInputs } from "./reduce";
import type { DeskData } from "./types";

/**
 * Master 04G: strategies running on the desk's own tick.
 *
 * Reducer-level tests: the real `advance`, routing, admission and risk code,
 * with candles handed in. They are not Durable Object integration tests; the
 * project has no Workers test pool.
 */

/** A Friday, 12:00 in London, on a bar boundary for every timeframe. */
const NOW = Date.UTC(2026, 0, 2, 12, 0, 0);
const TICK = 2_500;

const RULES: RiskRuleSet = {
  ...seedDeskData().defaults,
  positionsPerSetup: 1,
  partials: [],
  stopLossPips: 500,
  takeProfitPips: 900,
  breakEven: { enabled: false, triggerPips: 0, offsetPips: 0 },
  trailing: { enabled: false, startPips: 0, distancePips: 0 },
  maxHoldingMinutes: 0,
};

const { preset: _preset, ...BASE } = OPEN_CONFIG;
type Config = Partial<StrategyAssignmentConfig>;

const quote = (symbol: string, mid: number, now: number, over = {}) => ({
  symbol, instrument: symbol, bid: mid, ask: mid, mid,
  spread: symbol === "XAUUSD" ? 0.2 : 0.00008, quotedAt: now, tradeable: true, ...over,
});

const feedAt = (now: number, over: Record<string, unknown> = {}, price = 3750): DeskData["feed"] => ({
  status: "live", source: "test", fetchedAt: now, unsupported: [], failure: null,
  quotes: { XAUUSD: quote("XAUUSD", price, now, over), EURUSD: quote("EURUSD", 1.1, now, over) },
});

/** A live desk with one running account per configuration, each assigned. */
async function desk(configs: Config[], over: Partial<DeskData> = {}): Promise<DeskData> {
  const accounts = configs.map((_, i) => accountFixture(`acc-${i + 1}`));
  const assignments = await Promise.all(
    configs.map(async (c, i) => {
      const config = { ...BASE, ...c };
      const print = await fingerprintConfig(config);
      return assignmentFixture({
        id: `asg-${i + 1}`,
        accountId: `acc-${i + 1}`,
        config,
        configFingerprint: typeof print === "string" ? print : "",
      });
    }),
  );
  const base: DeskData = {
    ...seedDeskData(),
    providers: [PROVIDER],
    accounts,
    strategies: [strategyFixture({ accountIds: accounts.map((a) => a.id) })],
    assignments,
    defaults: RULES,
    overrides: {},
    accountLoops: {},
    feed: feedAt(NOW),
    ...over,
  };
  return setAllLoops(syncLoops(base, NOW), "Running", NOW);
}

const live = (shape: Shape, o: Partial<Parameters<typeof series>[1]> = {}): CandleSeries =>
  series(shape, { now: NOW, mode: "live", ...o });
const inputs = (...all: CandleSeries[]): EntryInputs => ({
  candles: book(...all),
  parameters: ACTIVE_PARAMETERS,
});
/** On a live feed nothing in a tick may consult the dice. */
const noDice = () => {
  throw new Error("an entry decision used randomness");
};
const step = (data: DeskData, entry: EntryInputs, now = NOW) =>
  advance(data, now, noDice, TEST_OPERATOR, entry);
const decided = (data: DeskData, account = "acc-1", slot = "XAUUSD") =>
  loopFor(data, account)?.decisions?.[slot];
const sides = (data: DeskData) =>
  Object.fromEntries(data.positions.map((p) => [p.accountId, p.direction]));

describe("determinism", () => {
  it("same desk, same candles, same answer, with no randomness to consult", async () => {
    const data = await desk([{}]);
    const a = step(data, inputs(live("pullback")));
    const b = step(data, inputs(live("pullback")));
    expect(a.data).toEqual(b.data);
    expect(a.data.positions).toHaveLength(1);
  });

  it("does not depend on the order symbols are stored in", async () => {
    const market = inputs(live("pullback"), live("pullback", { symbol: "EURUSD", price: 1.1 }));
    const one = step(await desk([{ symbols: ["XAUUSD", "EURUSD"] }]), market);
    const two = step(await desk([{ symbols: ["EURUSD", "XAUUSD"] }]), market);
    expect(one.data.positions).toEqual(two.data.positions);
    // One entry per account per step, even with two setups on offer.
    expect(one.data.positions).toHaveLength(1);
  });

  it("has no source of randomness in the decision path", () => {
    for (const file of [
      "../sim/signals.ts", "../sim/admit.ts", "../strategy/rules.ts",
      "../news/calendar.ts", "../strategy/sessions.ts", "../strategy/market-data.ts", "../strategy/parameters.ts",
    ]) {
      const code = readFileSync(new URL(file, import.meta.url), "utf8")
        .replace(/\/\*[\s\S]*?\*\//g, "")
        .replace(/\/\/.*$/gm, "");
      expect(code, file).not.toMatch(/random|Date\.now/i);
    }
  });
});

describe("approval of the thresholds", () => {
  it("is required: the desk takes no built-in entry without it", async () => {
    const market = { candles: book(live("pullback")), parameters: null };
    const r = step(await desk([{}]), market);
    expect(r.data.positions).toHaveLength(0);
    expect(decided(r.data, "acc-1", "*")?.reason).toBe("parameters-not-approved");
  });

  it("a caller that says nothing gets the approved set, and no candles", async () => {
    const r = advance(await desk([{}]), NOW, noDice, TEST_OPERATOR);
    expect(r.data.positions).toHaveLength(0);
    expect(decided(r.data)).toMatchObject({
      reason: "candles-unavailable",
      parameters: "approved-paper-1",
    });
  });
});

describe("each account trades its own configuration", () => {
  it("two accounts on one strategy take opposite sides of one bar", async () => {
    const data = await desk([{ kind: "breakout" }, { kind: "mean-reversion" }, {}]);
    const r = step(data, inputs(live("spike")));
    expect(sides(r.data)).toEqual({ "acc-1": "long", "acc-2": "short" });
    expect(decided(r.data, "acc-3")?.reason).toBe("no-setup");
  });

  it("changing one account's configuration changes only that account", async () => {
    const market = inputs(live("pullback"));
    const before = step(await desk([{}, {}]), market).data;
    expect(sides(before)).toEqual({ "acc-1": "long", "acc-2": "long" });

    const blocks: Array<[Config, string, string]> = [
      [{ direction: "short" }, "XAUUSD", "direction-not-allowed"],
      [{ sessions: ["Tokyo"] }, "*", "outside-session"],
      [{ customWindow: { enabled: true, start: "13:00", end: "14:00" } }, "*", "outside-custom-window"],
      [{ newsBlackout: true }, "*", "news-feed-unavailable"],
      [{ spreadLimitPoints: 19 }, "XAUUSD", "spread-too-wide"],
      [{ kind: "breakout" }, "XAUUSD", "no-setup"],
      [{ timeframe: "1m" }, "XAUUSD", "candles-unavailable"],
    ];
    for (const [change, slot, reason] of blocks) {
      const after = step(await desk([change, {}]), market).data;
      expect(sides(after), reason).toEqual({ "acc-2": "long" });
      expect(decided(after, "acc-1", slot)?.reason).toBe(reason);
      expect(decided(after, "acc-2")).toEqual(decided(before, "acc-2"));
    }
  });

  it("records each account's own assignment and fingerprint", async () => {
    const data = await desk([{ kind: "breakout" }, { kind: "mean-reversion" }]);
    const r = step(data, inputs(live("spike")));
    for (const [i, a] of data.assignments!.entries()) {
      expect(decided(r.data, `acc-${i + 1}`)).toMatchObject({
        assignmentId: a.id,
        configFingerprint: a.configFingerprint,
        kind: a.config.kind,
      });
    }
  });

  it("the timeframe picks the candles", async () => {
    const market = inputs(live("flat", { timeframe: "1m" }), live("pullback", { timeframe: "15m" }));
    const r = step(await desk([{ timeframe: "1m" }, { timeframe: "15m" }]), market);
    expect(sides(r.data)).toEqual({ "acc-2": "long" });
    expect(decided(r.data, "acc-1")?.reason).toBe("no-setup");
  });

  it("the filters change the outcome", async () => {
    const market = inputs(live("spike"));
    const fade: Config = { kind: "mean-reversion" };
    const r = step(await desk([fade, { ...fade, trendFilter: true }]), market);
    expect(sides(r.data)).toEqual({ "acc-1": "short" });
    expect(decided(r.data, "acc-2")?.reason).toBe("trend-filter");

    const narrow: EntryInputs = {
      ...market,
      parameters: { ...PROPOSED_PARAMETERS, volatility: { baselineBars: 50, min: 5, max: 9 } },
    };
    const v = step(await desk([fade, { ...fade, volatilityFilter: true }]), narrow);
    expect(sides(v.data)).toEqual({ "acc-1": "short" });
    expect(decided(v.data, "acc-2")?.reason).toBe("volatility-filter");
  });
});

describe("cooldown and repeat entries survive a restart", () => {
  /** What a hibernated object comes back with: only what was stored. */
  const restart = (d: DeskData): DeskData => JSON.parse(JSON.stringify(d)) as DeskData;

  it("enters once per bar, however many ticks the bar lasts", async () => {
    let data = step(await desk([{}]), inputs(live("pullback"))).data;
    for (let i = 1; i <= 10; i += 1) {
      const now = NOW + i * TICK;
      data = restart(step({ ...data, feed: feedAt(now) }, inputs(live("pullback")), now).data);
    }
    expect(data.positions).toHaveLength(1);
    expect(decided(data)?.reason).toBe("signal-already-used");
  });

  it("still counts a trade that has since closed", async () => {
    const opened = step(await desk([{}]), inputs(live("pullback"))).data;
    const p = opened.positions[0];
    const data: DeskData = {
      ...opened,
      positions: [],
      closedTrades: [{
        id: "ct-1", ticket: p.ticket, accountId: p.accountId, symbol: p.symbol,
        direction: p.direction, lots: p.lots, entryPrice: p.entryPrice, exitPrice: p.entryPrice,
        openedAt: p.openedAt, closedAt: p.openedAt, pnl: 1, rMultiple: 0,
        strategyId: p.strategyId, exitReason: "Take profit",
      }],
    };
    expect(step(restart(data), inputs(live("pullback")), NOW + TICK).data.positions).toHaveLength(0);
  });

  it("holds the cooldown per account, and lets it lapse", async () => {
    const step5 = TIMEFRAME_MS["5m"];
    let data = step(
      await desk([{ cooldownSeconds: 600 }, { cooldownSeconds: 60 }]),
      inputs(live("pullback")),
    ).data;
    const count = (id: string) => data.positions.filter((p) => p.accountId === id).length;
    expect([count("acc-1"), count("acc-2")]).toEqual([1, 1]);

    const tickAt = (now: number) => {
      data = restart({ ...data, feed: feedAt(now) });
      data = step(data, inputs(live("pullback", { now })), now).data;
    };
    tickAt(NOW + step5);
    expect([count("acc-1"), count("acc-2")]).toEqual([1, 2]);
    expect(decided(data, "acc-1", "*")?.reason).toBe("cooldown");
    tickAt(NOW + 2 * step5);
    expect(count("acc-1")).toBe(2);
  });
});

describe("missing, stale or mismatched data opens nothing", () => {
  const cases: Array<[string, CandleBook, Record<string, unknown>, string]> = [
    ["no candles", {}, {}, "candles-unavailable"],
    ["old candles", book(live("pullback", { now: NOW - 900_000 })), {}, "candles-stale"],
    ["simulated candles", book(live("pullback", { mode: "simulated" })), {}, "candle-source-mismatch"],
    ["an old quote", book(live("pullback")), { quotedAt: NOW - 20_001 }, "quote-stale"],
    ["a closed market", book(live("pullback")), { tradeable: false }, "quote-untradeable"],
    ["no spread", book(live("pullback")), { spread: null }, "spread-unavailable"],
    ["a spread that is not a number", book(live("pullback")), { spread: Number.NaN }, "spread-unavailable"],
  ];
  it.each(cases)("%s", async (_name, candles, over, reason) => {
    const r = step(await desk([{}], { feed: feedAt(NOW, over) }), {
      candles,
      parameters: PROPOSED_PARAMETERS,
    });
    expect(r.data.positions).toHaveLength(0);
    expect(decided(r.data)?.reason).toBe(reason);
  });

  it("a desk on modelled prices is not lent real history", async () => {
    const simulated = { ...seedDeskData().feed, status: "simulated" as const };
    const r = advance(await desk([{}], { feed: simulated }), NOW, () => 0.5, TEST_OPERATOR, inputs(live("pullback")));
    expect(r.data.positions).toHaveLength(0);
    expect(decided(r.data)?.reason).toBe("candle-source-mismatch");
  });
});

describe("a signal is a request, not permission", () => {
  it("cannot get past eligibility, risk or an incomplete configuration", async () => {
    const market = inputs(live("pullback"));
    const ok = await desk([{}]);
    expect(step(ok, market).data.positions).toHaveLength(1);

    const { automationEligibility: _gone, ...ineligible } = ok.accounts[0];
    const refused: Array<[Partial<DeskData>, string]> = [
      [{ accounts: [ineligible as DeskData["accounts"][0]] }, "automation-not-permitted"],
      [{ defaults: { ...RULES, maxOpenPositions: 0 } }, "max-open-positions"],
      [{ defaults: { ...RULES, maxAccountExposurePct: 0.01 } }, "exposure-cap"],
      [{ defaults: { ...RULES, maxSpreadPoints: 5 } }, "spread-too-wide"],
    ];
    for (const [over, reason] of refused) {
      const r = step({ ...ok, ...over }, market);
      expect(r.data.positions, reason).toHaveLength(0);
      const all = Object.values(loopFor(r.data, "acc-1")!.decisions!);
      expect(all.map((d) => d.reason)).toEqual([reason]);
    }
  });

  it("one account's malformed configuration does not stop another", async () => {
    const data = await desk([{ entrySensitivity: undefined }, {}]);
    expect(sides(step(data, inputs(live("pullback"))).data)).toEqual({ "acc-2": "long" });
  });

  it("open positions are managed whatever the entry rules say", async () => {
    const opened = step(await desk([{}]), inputs(live("pullback"))).data;
    const held: SimulatedPosition = { ...opened.positions[0], stopLoss: 3749 };
    for (const change of [{ newsBlackout: true }, { sessions: [] }, { direction: "short" }] as Config[]) {
      const later = NOW + 200_000;
      const data = await desk([change], { positions: [held], feed: feedAt(later, {}, 3740) });
      const r = step(data, { candles: {}, parameters: null }, later);
      expect(r.data.positions).toHaveLength(0);
      expect(r.data.closedTrades[0].exitReason).toBe("Stop loss");
    }
  });
});

describe("engine proposals are held to the account's own configuration", () => {
  beforeEach(() => void vi.useFakeTimers({ toFake: ["Date"], now: NOW }));
  afterEach(() => void vi.useRealTimers());

  const proposal: Proposal = {
    proposalId: "prop-000001", deskId: TEST_OPERATOR, symbol: "XAUUSD", direction: "long",
    entryType: "market", entryPrice: null, stopLoss: 3700, takeProfits: [3800],
    strategyId: "engine-strat", regime: "trend", setupScore: 0.8,
    createdAt: NOW, expiresAt: NOW + 60_000,
  };
  const send = (data: DeskData) =>
    admitProposal({
      data: { ...data, engine: { ...INITIAL_ENGINE_STATE, bound: true, lastSeenAt: NOW } },
      proposal, deskId: TEST_OPERATOR, prices: { XAUUSD: 3750 }, spreads: { XAUUSD: 20 },
      receivedAt: NOW, now: NOW,
    });

  it("refuses by direction, hours and news, account by account", async () => {
    const r = send(await desk([
      {},
      { direction: "short" },
      { sessions: ["Tokyo"] },
      { customWindow: { enabled: true, start: "01:00", end: "02:00" } },
      { newsBlackout: true },
    ]));
    expect(r.positions.map((p) => p.accountId)).toEqual(["acc-1"]);
    const control = Object.fromEntries(
      r.record.accounts!.map((a) => [
        a.accountId,
        a.outcome.kind === "rejected" ? [a.outcome.reason, a.outcome.control] : "accepted",
      ]),
    );
    expect(control).toEqual({
      "acc-1": "accepted",
      "acc-2": ["strategy-config-blocked", "direction-not-allowed"],
      "acc-3": ["strategy-config-blocked", "outside-session"],
      "acc-4": ["strategy-config-blocked", "outside-custom-window"],
      "acc-5": ["strategy-config-blocked", "news-feed-unavailable"],
    });
  });
});

describe("what is recorded", () => {
  it("an entry carries its strategy, configuration, data and conditions", async () => {
    const data = await desk([{ trendFilter: true }]);
    const r = step(data, inputs(live("pullback")));
    const event = r.events.find((e) => e.type === "order.filled")!;
    expect(event.accountId).toBe("acc-1");
    expect(event.details).toMatchObject({
      strategyId: "str-1",
      strategyKind: "momentum-pullback",
      assignmentId: "asg-1",
      configFingerprint: data.assignments![0].configFingerprint,
      parameters: "approved-paper-1",
      // Blackout is off here, and the record says what that means.
      newsBlackout: false,
      newsProtection: "none",
      decision: "entry",
      side: "long",
      priceFeed: "live",
      candleSource: "fixture",
      candleMode: "live",
      candleClosedAt: new Date(NOW).toISOString(),
      "condition.trend": "up",
      "condition.long.resumed": true,
      simulated: true,
      realExecution: false,
    });
    expect(data.assignments![0].configFingerprint).toMatch(/^a3\.1:/);
  });

  it("a standing refusal is journalled once, not every tick", async () => {
    let data = await desk([{ newsBlackout: true }]);
    const rows: string[] = [];
    for (let i = 0; i < 400; i += 1) {
      const r = step(data, inputs(), NOW + i * TICK);
      rows.push(...r.events.map((e) => e.type));
      data = r.data;
    }
    expect(rows).toEqual(["signal.rejected"]);
  });

  it("a refused setup is journalled once per bar, with its reason", async () => {
    let data = await desk([{ direction: "short" }]);
    const rows: Array<string | number | boolean | null> = [];
    for (const now of [NOW, NOW + TICK, NOW + 300_000, NOW + 300_000 + TICK]) {
      const r = step({ ...data, feed: feedAt(now) }, inputs(live("pullback", { now })), now);
      rows.push(...r.events.map((e) => e.details.decision));
      data = r.data;
    }
    expect(rows).toEqual(["direction-not-allowed", "direction-not-allowed"]);
  });

  it("refusals alternating every tick cannot flood the journal", async () => {
    let data = await desk([{ direction: "short" }]);
    let rows = 0;
    for (let i = 0; i < 100; i += 1) {
      const now = NOW + i * TICK;
      const feed = feedAt(now, i % 2 ? { tradeable: false } : {});
      const r = step({ ...data, feed }, inputs(live("pullback")), now);
      rows += r.events.length;
      data = r.data;
    }
    expect(rows).toBe(1);
  });

  it("no setup is recorded on the loop and kept out of the journal", async () => {
    const r = step(await desk([{}]), inputs(live("flat")));
    expect(r.events).toHaveLength(0);
    expect(decided(r.data)).toMatchObject({ reason: "no-setup", barClosedAt: NOW });
  });
});

describe("which candles a tick asks for", () => {
  it("only what running, permitted accounts could use, once each", async () => {
    const data = await desk([
      {},
      {},
      { timeframe: "1m", symbols: ["EURUSD"] },
      { newsBlackout: true, timeframe: "15m" },
    ]);
    expect(wantedSeries(data, PROPOSED_PARAMETERS, NOW)).toEqual([
      { symbol: "XAUUSD", timeframe: "5m" },
      { symbol: "EURUSD", timeframe: "1m" },
    ]);
    expect(wantedSeries(data, null, NOW)).toEqual([]);
    expect(wantedSeries(setAllLoops(data, "Paused", NOW), PROPOSED_PARAMETERS, NOW)).toEqual([]);
    const bound = { ...data, engine: { ...INITIAL_ENGINE_STATE, bound: true } };
    expect(wantedSeries(bound, PROPOSED_PARAMETERS, NOW)).toEqual([]);
  });
});

describe("entering while another position's price is frozen", () => {
  it("still enters, and the journal says the limits used a last known value", async () => {
    const data = await desk([{ symbols: ["EURUSD"] }, { symbols: ["EURUSD"] }]);
    const held = {
      id: "g", ticket: "G", accountId: "acc-1", strategyId: "str-1", symbol: "XAUUSD", direction: "long",
      lots: 0.01, initialLots: 0.01, entryPrice: 3750, currentPrice: 3749, markedAt: NOW - 30_000, stopLoss: 3700,
      takeProfits: [], pipSize: 0.1, pipValue: 10, openedAt: new Date(NOW - 7_200_000).toISOString(), status: "Open",
      orderType: "Market", spreadPoints: 20, slippagePoints: 5, markedToMarket: true, priceBasis: "quote",
    } as SimulatedPosition;
    const { XAUUSD: _, ...quotes } = data.feed.quotes;
    const r = step({ ...data, positions: [held], feed: { ...data.feed, quotes } }, inputs(live("pullback", { symbol: "EURUSD", price: 1.1 })));
    const filled = r.events.filter((e) => e.type === "order.filled");
    expect(filled.map((e) => [e.accountId, e.details?.["valuation.lastKnown"]])).toEqual([
      ["acc-1", "XAUUSD"], ["acc-2", undefined],
    ]);
    expect(filled[0].details?.["valuation.since"]).toBe(new Date(NOW - 30_000).toISOString());
  });
});

/**
 * The smallest honest backtest: the real tick, replayed over fixture history
 * one bar at a time, seeing only bars that had closed by then. It checks that
 * a run is reproducible and never looks ahead. It is not evidence of results.
 */
describe("replaying history", () => {
  async function replay(shape: Shape, config: Config) {
    const full = live(shape).candles;
    let data = await desk([config]);
    const entries: Array<[string, string]> = [];
    for (let i = 100; i < full.length; i += 1) {
      const now = full[i].time + TIMEFRAME_MS["5m"];
      // The whole file is offered, future bars included and marked complete.
      const r = step({ ...data, feed: feedAt(now, {}, full[i].close) }, inputs(live(shape)), now);
      for (const p of r.data.positions) {
        if (!data.positions.some((q) => q.id === p.id)) entries.push([p.openedAt, p.direction]);
      }
      data = r.data;
    }
    return entries;
  }

  it("gives the same entries twice, at the bar the setup completed", async () => {
    const first = await replay("spike", { kind: "breakout" });
    expect(first).toEqual([[new Date(NOW).toISOString(), "long"]]);
    expect(await replay("spike", { kind: "breakout" })).toEqual(first);
    expect(await replay("flat", { kind: "breakout" })).toEqual([]);
  });
});
