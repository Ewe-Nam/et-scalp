import { describe, expect, it, vi } from "vitest";

// About other controls, so entries are let through to reach them. The real
// policy is tested in `strategy/retirement.test.ts`.
vi.mock("../strategy/approvals", () => import("../strategy/approvals-fixture"));
vi.mock("../strategy/entry-rules", () => import("../strategy/entry-rules-fixture"));

import { describeEntryBlock, generateSignals } from "./signals";
import { eligibleAccount, TEST_OPERATOR } from "./admission-fixtures";
import { book, series } from "../strategy/candle-fixtures";
import type { CandleBook } from "../strategy/market-data";
import { APPROVED_PAPER_PARAMETERS } from "../strategy/parameters";
import type {
  ProviderPolicy,
  BrokerAccount,
  ClosedTrade,
  RiskOverrideMap,
  RiskRuleSet,
  SimulatedPosition,
  StrategyProfile,
} from "../types";

/**
 * The gate stack, pinned.
 *
 * Every early return in generateSignals is a limit the operator configured
 * somewhere in the risk editor, and a limit that silently stops applying is
 * worse than one that was never built - the figure is still on the card, so
 * the desk looks protected. These tests exist to notice that.
 *
 * Each case is given candles that hold a genuine setup (Master 04G replaced the
 * coin flip these used to rig), so the point is never whether a setup appears,
 * it is which gate decided. The entry rules themselves are tested in
 * `src/lib/strategy/`.
 */

const NOW = Date.UTC(2026, 0, 2, 12, 0, 0);

/** Candles holding a setup on both symbols these cases use. */
const setup = (side: "long" | "short" = "long"): CandleBook =>
  book(
    series("pullback", { now: NOW, side }),
    series("pullback", { now: NOW, side, symbol: "EURUSD", price: 1.1 }),
  );
/** Candles with nothing in them to trade. */
const FLAT = book(series("flat", { now: NOW }));

const RULES: RiskRuleSet = {
  sizingMode: "fixed-lot",
  riskPerTrade: 0.5,
  baseLotSize: 0.5,
  positionsPerSetup: 1,
  maxOpenSetups: 3,
  maxOpenPositions: 6,
  maxAccountExposurePct: 0,
  stopLossPips: 45,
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
  // The per-account opt-in. Readiness gates on it, not the signal generator,
  // so it is set here only to satisfy the type.
  automationEnabled: true,
  lastUpdate: new Date(NOW).toISOString(),
};

/**
 * The same account, declared on a provider and carrying genuine eligibility.
 *
 * Master 04D made admission refuse an account with no eligibility record, so
 * suites that are testing a cooldown or a spread cap need an account that
 * passes the new gate — otherwise every one of them would fail on eligibility
 * and prove nothing about the gate it was written for. The tests that
 * exercise the eligibility gate itself live in `admission-eligibility.test.ts`
 * and build their own fixtures.
 */
const { account: ELIGIBLE, providers: PROVIDERS } = eligibleAccount(ACCOUNT);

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

interface Over {
  accounts?: BrokerAccount[];
  strategies?: StrategyProfile[];
  positions?: SimulatedPosition[];
  closedTrades?: ClosedTrade[];
  defaults?: RiskRuleSet;
  overrides?: RiskOverrideMap;
  prices?: Record<string, number>;
  spreads?: Record<string, number>;
  candles?: CandleBook;
  now?: number;
  providers?: ProviderPolicy[];
  operatorId?: string | null;
}

function signal(over: Over = {}) {
  return generateSignals({
    accounts: over.accounts ?? [ELIGIBLE],
    strategies: over.strategies ?? [STRATEGY],
    positions: over.positions ?? [],
    closedTrades: over.closedTrades ?? [],
    defaults: over.defaults ?? RULES,
    overrides: over.overrides ?? {},
    prices: over.prices ?? { XAUUSD: 3750 },
    spreads: over.spreads ?? { XAUUSD: 20 },
    activeStrategyId: STRATEGY.id,
    selectedAccountId: ACCOUNT.id,
    now: over.now ?? NOW,
    providers: over.providers ?? PROVIDERS,
    operatorId: over.operatorId === undefined ? TEST_OPERATOR : over.operatorId,
    feed: "simulated",
    candles: over.candles ?? setup(),
    parameters: APPROVED_PAPER_PARAMETERS,
  });
}

/** A closed trade on this account, `minsAgo` minutes old. */
function closed(over: Partial<ClosedTrade> & { minsAgo?: number } = {}): ClosedTrade {
  const { minsAgo = 5, ...rest } = over;
  const at = NOW - minsAgo * 60_000;
  return {
    id: `ct-${at}-${Math.random()}`,
    ticket: "48300001",
    accountId: ACCOUNT.id,
    symbol: "XAUUSD",
    direction: "long",
    lots: 0.5,
    entryPrice: 3750,
    exitPrice: 3755,
    openedAt: new Date(at).toISOString(),
    closedAt: new Date(at).toISOString(),
    pnl: 10,
    rMultiple: 0.2,
    strategyId: STRATEGY.id,
    exitReason: "Take profit",
    ...rest,
  };
}

function open(over: Partial<SimulatedPosition> = {}): SimulatedPosition {
  return {
    id: `pos-${Math.random()}`,
    ticket: "48300002",
    accountId: ACCOUNT.id,
    symbol: "XAUUSD",
    direction: "long",
    lots: 0.5,
    initialLots: 0.5,
    entryPrice: 3750,
    currentPrice: 3750,
    stopLoss: null,
    takeProfits: [],
    openedAt: new Date(NOW).toISOString(),
    status: "Open",
    orderType: "Market",
    strategyId: STRATEGY.id,
    pipValue: 1,
    pipSize: 0.1,
    spreadPoints: 20,
    slippagePoints: 0,
    markedToMarket: true,
    ...over,
  };
}

describe("the baseline", () => {
  it("opens a setup when every gate is open and the candles hold one", () => {
    const r = signal();
    expect(r.opened).toHaveLength(1);
    expect(r.opened[0].symbol).toBe("XAUUSD");
    expect(r.halt).toBeNull();
  });

  it("opens nothing when there is no setup, and does not call it a limit", () => {
    const r = signal({ candles: FLAT });
    expect(r.decisions.map((d) => d.reason)).toEqual(["no-setup"]);
    expect(r.opened).toHaveLength(0);
    expect(r.halt).toBeNull();
  });
});

it("shares the risk setting between the orders of a built-in setup", () => {
  // 1% of the account to the configured stop, halved over two orders. Gold is $10 a pip per lot.
  const equity = 10_000;
  const r = signal({
    accounts: [{ ...ELIGIBLE, equity }],
    defaults: { ...RULES, sizingMode: "percent-risk", riskPerTrade: 1, positionsPerSetup: 2, maxOpenPositions: 6, stopLossPips: 50 },
  });
  // $50 an order / (50 x $10) = 0.10.
  expect(r.opened.map((p) => p.lots)).toEqual([0.1, 0.1]);
  expect(Math.abs(r.opened[0].entryPrice - r.opened[0].stopLoss!)).toBeCloseTo(5, 6);
});

describe("limits that stop the day", () => {
  it("halts on the daily loss limit", () => {
    const r = signal({
      defaults: { ...RULES, dailyLossLimit: 250 },
      closedTrades: [closed({ pnl: -260 })],
    });

    expect(r.opened).toHaveLength(0);
    expect(r.halt?.reason).toBe("daily-loss");
    expect(r.halt?.accountId).toBe(ACCOUNT.id);
  });

  it("halts on consecutive losses", () => {
    const r = signal({
      defaults: { ...RULES, maxConsecutiveLosses: 3 },
      closedTrades: ["1", "2", "3"].map((ticket) => closed({ ticket, pnl: -1 })),
    });

    expect(r.halt?.reason).toBe("consecutive-losses");
  });

  it("counts a break-even trade toward the consecutive-loss breaker", () => {
    // Deliberate: a scratch is not a win. Documented because it is the kind of
    // edge that looks like a bug from the outside.
    const r = signal({
      defaults: { ...RULES, maxConsecutiveLosses: 2 },
      closedTrades: ["1", "2"].map((ticket) => closed({ ticket, pnl: 0 })),
    });

    expect(r.halt?.reason).toBe("consecutive-losses");
  });

  it("does not halt while the limits are unset", () => {
    const r = signal({ closedTrades: [closed({ pnl: -5000 })] });
    expect(r.halt).toBeNull();
    expect(r.opened).toHaveLength(1);
  });
});

describe("limits that stop the step", () => {
  it("refuses when the setup would exceed the open-position cap", () => {
    const r = signal({
      defaults: { ...RULES, maxOpenPositions: 2, positionsPerSetup: 2 },
      positions: [open()],
    });

    // 1 open + 2 more would be 3, past a cap of 2.
    expect(r.opened).toHaveLength(0);
    expect(r.halt).toBeNull();
  });

  it("counts setups by symbol and open time, not by ticket number", () => {
    // Two positions opened together on one symbol are ONE setup. Reading this
    // out of the ticket string only ever worked for the seeded numbering.
    const together = new Date(NOW - 1000).toISOString();
    const r = signal({
      defaults: { ...RULES, maxOpenSetups: 2 },
      positions: [
        open({ ticket: "99999991", openedAt: together }),
        open({ ticket: "77777772", openedAt: together }),
      ],
    });

    expect(r.opened).toHaveLength(1);
  });

  it("refuses at the setup cap", () => {
    const r = signal({
      defaults: { ...RULES, maxOpenSetups: 2 },
      positions: [
        open({ openedAt: new Date(NOW - 5000).toISOString() }),
        open({ openedAt: new Date(NOW - 9000).toISOString() }),
      ],
    });

    expect(r.opened).toHaveLength(0);
  });

  it("counts tickets, not setups, against the hourly cap", () => {
    // The distinction matters: positionsPerSetup 2 means a cap of 12 is six
    // setups an hour, which is not what the label leads an operator to expect.
    const recent = [closed({ minsAgo: 10 }), closed({ minsAgo: 20 })];

    expect(signal({ defaults: { ...RULES, maxTradesPerHour: 3 }, closedTrades: recent }).opened)
      .toHaveLength(1);
    expect(signal({ defaults: { ...RULES, maxTradesPerHour: 2 }, closedTrades: recent }).opened)
      .toHaveLength(0);
  });

  it("lets the hourly cap lapse as trades age out of the window", () => {
    const old = [closed({ minsAgo: 61 }), closed({ minsAgo: 90 })];
    const r = signal({ defaults: { ...RULES, maxTradesPerHour: 2 }, closedTrades: old });

    expect(r.opened).toHaveLength(1);
  });

  it("honours the per-minute cap", () => {
    const r = signal({
      defaults: { ...RULES, maxOrdersPerMinute: 1 },
      closedTrades: [closed({ minsAgo: 0 })],
    });

    expect(r.opened).toHaveLength(0);
  });

  it("measures cooldown from the last entry on the account, whatever the symbol", () => {
    const strategies = [{ ...STRATEGY, cooldownSeconds: 180, symbols: ["XAUUSD", "EURUSD"] }];
    const prices = { XAUUSD: 3750, EURUSD: 1.1 };
    const spreads = { XAUUSD: 20, EURUSD: 8 };
    const eurTrade = [closed({ symbol: "EURUSD", minsAgo: 1 })];

    // A EURUSD entry one minute ago blocks a gold entry now.
    expect(signal({ strategies, prices, spreads, closedTrades: eurTrade }).opened).toHaveLength(0);
    // Four minutes ago, past the 180s cooldown, it does not.
    expect(
      signal({
        strategies,
        prices,
        spreads,
        closedTrades: [closed({ symbol: "EURUSD", minsAgo: 4 })],
      }).opened,
    ).toHaveLength(1);
  });
});

describe("the spread gate", () => {
  it("refuses a spread wider than the strategy's limit", () => {
    const strategies = [{ ...STRATEGY, spreadLimitPoints: 32 }];

    expect(signal({ strategies, spreads: { XAUUSD: 44 } }).opened).toHaveLength(0);
    expect(signal({ strategies, spreads: { XAUUSD: 30 } }).opened).toHaveLength(1);
  });

  it("takes the tighter of the strategy limit and the resolved rules", () => {
    const strategies = [{ ...STRATEGY, spreadLimitPoints: 60 }];
    const defaults = { ...RULES, maxSpreadPoints: 40 };

    expect(signal({ strategies, defaults, spreads: { XAUUSD: 44 } }).opened).toHaveLength(0);
  });

  it("reads the symbol tier of the rules, not just the account's", () => {
    // The bug this pins: rules were resolved before a symbol was chosen, so a
    // per-symbol spread cap was stored, displayed with a "Symbol" badge, and
    // then ignored by the only code that opens a position.
    const defaults = { ...RULES, maxSpreadPoints: 32 };
    const overrides: RiskOverrideMap = { "symbol:XAUUSD": { maxSpreadPoints: 55 } };

    expect(signal({ defaults, spreads: { XAUUSD: 44 } }).opened).toHaveLength(0);
    expect(signal({ defaults, overrides, spreads: { XAUUSD: 44 } }).opened).toHaveLength(1);
  });

  it("sizes and stops the entry from the symbol's rules too", () => {
    const overrides: RiskOverrideMap = {
      "symbol:XAUUSD": { stopLossPips: 45, baseLotSize: 0.25 },
    };
    const p = signal({ overrides }).opened[0];

    expect(p.lots).toBe(0.25);
    // 45 pips x 0.1 = 4.50 below what the long paid, 3750.15.
    expect(p.stopLoss).toBeCloseTo(3745.65, 6);
  });

  it("falls back to the symbol's typical spread when the feed publishes none", () => {
    const strategies = [{ ...STRATEGY, spreadLimitPoints: 10 }];
    // XAUUSD's typical spread is wider than 10, so this must refuse rather
    // than treat "no quote" as "no spread".
    expect(signal({ strategies, spreads: {} }).opened).toHaveLength(0);
  });
});

describe("choosing the account", () => {
  it("refuses an account that is not Connected", () => {
    const r = signal({ accounts: [{ ...ACCOUNT, status: "Disconnected" }] });
    expect(r.opened).toHaveLength(0);
  });

  it("refuses an account the operator disabled", () => {
    const r = signal({ accounts: [{ ...ACCOUNT, enabled: false }] });
    expect(r.opened).toHaveLength(0);
  });

  it("prefers the account on screen where the strategy allows it", () => {
    // Built through the fixture rather than spread from ELIGIBLE: evidence is
    // bound to the account it was written about, so a copy with a new id
    // carries evidence naming the old one and is refused — correctly.
    const { account: other } = eligibleAccount({ ...ACCOUNT, id: "acc-2", label: "Other" });
    const strategies = [{ ...STRATEGY, accountIds: ["acc-2", "acc-1"] }];
    // acc-2 is first in the strategy, but acc-1 is the selected one.
    const r = signal({ accounts: [other, ELIGIBLE], strategies });

    expect(r.opened[0].accountId).toBe("acc-1");
  });

  it("falls back to the strategy's first eligible account when the selection is not one", () => {
    const { account: other } = eligibleAccount({ ...ACCOUNT, id: "acc-2", label: "Other" });
    const strategies = [{ ...STRATEGY, accountIds: ["acc-2"] }];
    const r = signal({ accounts: [other, ELIGIBLE], strategies });

    expect(r.opened[0].accountId).toBe("acc-2");
  });

  it("refuses an account whose simulated bot controls are off", () => {
    // The readiness list shows this as a row that blocks a start. While the
    // engine ignored it, that row was decoration.
    const r = signal({ accounts: [{ ...ACCOUNT, automationEnabled: false }] });
    expect(r.opened).toHaveLength(0);
  });

  it("refuses an account that no strategy trades", () => {
    const strategies = [{ ...STRATEGY, accountIds: [] }];
    expect(signal({ strategies }).opened).toHaveLength(0);
  });
});

/**
 * The two conditions that never clear on their own.
 *
 * A desk was started with an account added and no strategy created, and it
 * reported "Running" for 27 hours while opening nothing — because an
 * unconfigured gate and a satisfied one both look like silence from outside.
 * These pin the description the operator is shown to the test the loop runs.
 */
describe("saying why a desk cannot trade at all", () => {
  it("has nothing to report when the account is on the active strategy", () => {
    expect(describeEntryBlock(ACCOUNT, STRATEGY)).toBeNull();
  });

  it("reports a desk with no strategy", () => {
    expect(describeEntryBlock(ACCOUNT, undefined)?.detail).toContain("No strategy is active");
  });

  it("reports an account no strategy trades, and names both", () => {
    const block = describeEntryBlock(ACCOUNT, { ...STRATEGY, accountIds: [] });
    expect(block?.detail).toContain(ACCOUNT.label);
    expect(block?.detail).toContain(STRATEGY.name);
  });

  it("reports a desk with no account", () => {
    expect(describeEntryBlock(undefined, STRATEGY)?.detail).toContain("No account");
  });

  it("agrees with the loop: a blocked desk opens nothing", () => {
    const strategies = [{ ...STRATEGY, accountIds: [] }];
    expect(describeEntryBlock(ACCOUNT, strategies[0])).not.toBeNull();
    expect(signal({ strategies }).opened).toHaveLength(0);
  });
});

describe("choosing the symbol", () => {
  it("opens nothing when the feed prices none of the strategy's symbols", () => {
    expect(signal({ prices: {} }).opened).toHaveLength(0);
  });

  it("ignores a symbol the feed cannot price and takes one it can", () => {
    const strategies = [{ ...STRATEGY, symbols: ["BTCUSD", "XAUUSD"] }];
    const r = signal({ strategies, prices: { XAUUSD: 3750 } });

    expect(r.opened).toHaveLength(1);
    expect(r.opened[0].symbol).toBe("XAUUSD");
  });

  it("respects a long-only strategy", () => {
    // Two halves, because either alone could pass for the wrong reason: the
    // sell setup must be real (a "both" strategy takes it) and long-only must
    // still be able to trade (it takes the buy).
    const longOnly = [{ ...STRATEGY, direction: "long" as const }];

    const both = signal({ candles: setup("short") });
    expect(both.opened).toHaveLength(1);
    expect(both.opened[0].direction).toBe("short");

    const refused = signal({ candles: setup("short"), strategies: longOnly });
    expect(refused.opened).toHaveLength(0);
    expect(refused.decisions[0].reason).toBe("direction-not-allowed");

    const taken = signal({ strategies: longOnly });
    expect(taken.opened).toHaveLength(1);
    expect(taken.opened[0].direction).toBe("long");
  });

  it("puts a long's stop below the entry and a short's above", () => {
    const long = signal().opened[0];
    const short = signal({ candles: setup("short") }).opened[0];

    expect(long.direction).toBe("long");
    expect(long.stopLoss!).toBeLessThan(long.entryPrice);
    expect(short.direction).toBe("short");
    expect(short.stopLoss!).toBeGreaterThan(short.entryPrice);
  });
});

describe("what the opened position carries", () => {
  it("records the opening size, so partials are shares of it", () => {
    const p = signal().opened[0];
    expect(p.initialLots).toBe(p.lots);
  });

  it("opens at the ask with slippage, marked at the bid it would close on", () => {
    // Mid 3750, spread 20 points, five points of assumed slippage.
    const p = signal().opened[0];
    expect(p.entryPrice).toBe(3750.15);
    expect(p.currentPrice).toBe(3749.9);
    expect(p.markedToMarket).toBe(true);
  });

  it("says in the journal that nothing reached a broker", () => {
    const [event] = signal().events;
    expect(event.details.simulated).toBe(true);
    expect(event.details.realExecution).toBe(false);
  });

  it("opens one position per setup, as configured", () => {
    const r = signal({ defaults: { ...RULES, positionsPerSetup: 3 } });
    expect(r.opened).toHaveLength(3);
    expect(new Set(r.opened.map((p) => p.openedAt)).size).toBe(1);
  });
});

/*
 * The desk ships with no accounts and no strategies, so this is the state it
 * is actually in the first time anyone opens it. The sim loop still runs on a
 * timer against it, every tick, until the operator adds something - so "does
 * nothing, quietly" is a behaviour worth pinning rather than assuming.
 */
describe("an empty desk", () => {
  it("opens nothing when there are no accounts", () => {
    const r = signal({ accounts: [] });
    expect(r.opened).toHaveLength(0);
    expect(r.events).toHaveLength(0);
  });

  it("opens nothing when there are no strategies", () => {
    const r = signal({ strategies: [] });
    expect(r.opened).toHaveLength(0);
    expect(r.events).toHaveLength(0);
  });

  it("opens nothing when there is neither", () => {
    const r = signal({ accounts: [], strategies: [] });
    expect(r.opened).toHaveLength(0);
    expect(r.events).toHaveLength(0);
  });
});
