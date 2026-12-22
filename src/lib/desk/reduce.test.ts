import { describe, expect, it, vi } from "vitest";

// About other controls, so entries are let through to reach them. The real
// policy is tested in `strategy/retirement.test.ts`.
vi.mock("../strategy/approvals", () => import("../strategy/approvals-fixture"));

import { setAllLoops, syncLoops } from "./loops";
import { advance as advanceWith, applyCommand as applyCommandWith, seedDeskData } from "./reduce";
import { eligibleAccount, TEST_OPERATOR } from "../sim/admission-fixtures";
import { book, series, type Shape } from "../strategy/candle-fixtures";
import { PROPOSED_PARAMETERS } from "../strategy/parameters";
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

/** Master 04D: the tick now runs as the operator who owns the desk. */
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
    parameters: PROPOSED_PARAMETERS,
  });

import type { DeskData } from "./types";
import type {
  BrokerAccount,
  ComplianceRule,
  RiskRuleSet,
  SimulatedPosition,
  StrategyProfile,
} from "../types";

/**
 * The desk, away from the browser.
 *
 * These reducers used to be the bodies of zustand actions, which meant the
 * only way to exercise them was to mount a store. They are plain functions
 * now, and the reason that matters is not tidiness: the same functions run
 * inside the Durable Object with no page attached, so what is tested here is
 * what the bot actually does when nobody is watching.
 *
 * The engine and the signal generator have their own suites. What is pinned
 * here is the layer above them — which commands change what, and that the
 * loop reads its instructions from the desk rather than from a screen.
 */

const NOW = Date.UTC(2026, 0, 2, 12, 0, 0);

/** Always passes the symbol pick and the entry roll. */
const ALWAYS = () => 0;
/** Never passes the entry roll, and leaves the price walk flat-ish. */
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

// Genuine, account-bound eligibility, so these suites fail on the thing they
// are testing rather than on the Master 04D gate.
const { account: ACCOUNT, providers: PROVIDERS } = eligibleAccount(BASE_ACCOUNT);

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
  currentPrice: 3760,
  stopLoss: 3740,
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

/** A desk with one account, one strategy and whatever else a case needs. */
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
      ...over,
    },
    NOW,
  );
}

/** The desk with its prices coming from a feed rather than modelled. */
function live(data: DeskData, prices: Record<string, number>): DeskData {
  return {
    ...data,
    feed: {
      status: "live",
      source: "test",
      fetchedAt: NOW,
      unsupported: [],
      quotes: Object.fromEntries(
        Object.entries(prices).map(([symbol, mid]) => [
          symbol,
          {
            symbol,
            instrument: symbol,
            bid: mid,
            ask: mid,
            mid,
            spread: 0,
            quotedAt: NOW,
            tradeable: true,
          },
        ]),
      ),
      failure: null,
    },
  };
}

describe("a new desk", () => {
  it("ships no accounts, no strategies and no trades", () => {
    const data = seedDeskData();
    expect(data.accounts).toHaveLength(0);
    expect(data.strategies).toHaveLength(0);
    expect(data.positions).toHaveLength(0);
    expect(data.closedTrades).toHaveLength(0);
  });

  it("starts paused", () => {
    expect(seedDeskData().botState).toBe("Paused");
  });
});

describe("the loop with nobody watching", () => {
  it("trades the strategy and account the desk holds, not a page's selection", () => {
    const data = live(desk({ botState: "Running" }), { XAUUSD: 3750 });
    const { data: next } = advance(data, NOW, ALWAYS);
    expect(next.positions.length).toBeGreaterThan(0);
    expect(next.positions[0]?.accountId).toBe(ACCOUNT.id);
    expect(next.positions[0]?.strategyId).toBe(STRATEGY.id);
  });

  it("opens nothing when the account is assigned to no strategy", () => {
    /**
     * The real "nothing to trade" condition, after Phase A4.
     *
     * This used to clear `activeStrategyId`, which worked because the UI's
     * strategy selection was also the loop's routing authority. A4 §3 ends
     * that, so emptying the selection no longer stops anything — the
     * account still has its assignment. What does stop it is having no
     * route at all, which is what is set up here.
     */
    const data = live(
      desk({ botState: "Running", strategies: [{ ...STRATEGY, accountIds: [] }] }),
      { XAUUSD: 3750 },
    );
    expect(advance(data, NOW, ALWAYS).data.positions).toHaveLength(0);
  });

  it("does not let the page's strategy selection redirect the loop", () => {
    /**
     * A4 §11: *"UI selection changes do not redirect background
     * execution."* Clearing the selection a browser happens to be showing
     * must leave the server trading exactly what it was trading.
     */
    const base = live(desk({ botState: "Running" }), { XAUUSD: 3750 });
    const selected = advance(base, NOW, ALWAYS).data;
    const cleared = advance({ ...base, activeStrategyId: "", selectedAccountId: "" }, NOW, ALWAYS).data;

    expect(cleared.positions.length).toBe(selected.positions.length);
    expect(cleared.positions.map((p) => p.accountId)).toEqual(
      selected.positions.map((p) => p.accountId),
    );
  });

  it("opens nothing while paused", () => {
    const data = live(desk(), { XAUUSD: 3750 });
    expect(advance(data, NOW, ALWAYS).data.positions).toHaveLength(0);
  });

  it("changes nothing on a stale feed, and says why it is not entering", () => {
    const data = {
      ...desk({ botState: "Running", positions: [POSITION] }),
      feed: { ...seedDeskData().feed, status: "stale" as const },
    };
    const { data: next, events } = advance(data, NOW, ALWAYS);
    // The position as it was, plus the flag that says its price is not current.
    expect(next.positions).toEqual([
      { ...POSITION, unmanaged: { reason: "market-data-unavailable", since: NOW, told: false } },
    ]);
    expect(next.closedTrades).toHaveLength(0);
    // Until Master 04H this was silent.
    expect(events.map((e) => [e.type, e.details?.decision, e.accountId])).toEqual([
      ["signal.rejected", "market-data-unavailable", "acc-1"],
    ]);
  });

  it("walks its own prices when no feed is configured", () => {
    const data = desk();
    const { data: next } = advance(data, NOW, () => 0.9);
    expect(next.simPrices.XAUUSD).not.toBe(data.simPrices.XAUUSD);
  });

  it("moves the heartbeat even when nothing happened", () => {
    const { data: next } = advance(desk(), NOW, NEVER);
    expect(next.lastHeartbeat).toBe(NOW);
  });
});

describe("accounts", () => {
  it("takes its positions, overrides and selection with it when removed", () => {
    const data = desk({
      positions: [POSITION],
      overrides: { "account:acc-1": { stopLossPips: 10 } },
    });
    const { data: next } = applyCommand(data, { type: "removeAccount", id: "acc-1" });
    expect(next.accounts).toHaveLength(0);
    expect(next.positions).toHaveLength(0);
    expect(next.overrides["account:acc-1"]).toBeUndefined();
    expect(next.selectedAccountId).toBe("");
  });

  it("leaves another account's positions alone", () => {
    const other = { ...POSITION, id: "pos-2", accountId: "acc-2" };
    const data = desk({ positions: [POSITION, other] });
    const { data: next } = applyCommand(data, { type: "removeAccount", id: "acc-1" });
    expect(next.positions).toEqual([other]);
  });
});

describe("the locked paper-trading rule", () => {
  const locked = (): ComplianceRule[] =>
    seedDeskData().rules.filter((r) => r.locked);

  it("ships locked", () => {
    expect(locked().length).toBeGreaterThan(0);
  });

  it("cannot be switched off, even by a command sent by hand", () => {
    const rule = locked()[0]!;
    const { data } = applyCommand(seedDeskData(), {
      type: "toggleRule",
      id: rule.id,
      enabled: false,
    });
    expect(data.rules.find((r) => r.id === rule.id)?.enabled).toBe(rule.enabled);
  });

  it("cannot be edited", () => {
    const rule = locked()[0]!;
    const { data } = applyCommand(seedDeskData(), {
      type: "setRuleValue",
      id: rule.id,
      patch: { name: "Something else" },
    });
    expect(data.rules.find((r) => r.id === rule.id)?.name).toBe(rule.name);
  });

  it("cannot be removed", () => {
    const rule = locked()[0]!;
    const { data } = applyCommand(seedDeskData(), { type: "removeRule", id: rule.id });
    expect(data.rules.some((r) => r.id === rule.id)).toBe(true);
  });
});

describe("closing by hand", () => {
  it("books the trade at the current price and journals it once", () => {
    vi.useFakeTimers({ toFake: ["Date"], now: NOW });
    const data = live(desk({ positions: [POSITION] }), { XAUUSD: POSITION.currentPrice });
    const { data: next, events } = applyCommand(data, { type: "closePosition", id: "pos-1" });
    vi.useRealTimers();
    expect(next.positions).toHaveLength(0);
    expect(next.closedTrades).toHaveLength(1);
    // The bid, less the assumed slippage: five points of 0.01.
    expect(next.closedTrades[0]?.exitPrice).toBe(POSITION.currentPrice - 0.05);
    expect(next.closedTrades[0]?.exitReason).toBe("Manual close");
    expect(events).toHaveLength(1);
  });

  it("closes one account's book without touching another's", () => {
    const other = { ...POSITION, id: "pos-2", accountId: "acc-2" };
    const data = desk({ positions: [POSITION, other] });
    const { data: next } = applyCommand(data, {
      type: "closeAllPositions",
      accountId: "acc-1",
    });
    expect(next.positions).toEqual([other]);
    expect(next.closedTrades).toHaveLength(1);
  });

  it("does nothing, and says nothing, on a flat book", () => {
    const { data, events } = applyCommand(desk(), { type: "closeAllPositions" });
    expect(data.positions).toHaveLength(0);
    expect(events).toHaveLength(0);
  });
});

describe("the bot switch", () => {
  it("records every change in the journal", () => {
    const { data, events } = applyCommand(desk(), { type: "setBotState", state: "Running" });
    expect(data.botState).toBe("Running");
    expect(events).toHaveLength(1);
    expect(events[0]?.type).toBe("bot.start");
    expect(events[0]?.details?.realExecution).toBe(false);
  });

  /**
   * A desk started with nothing for the loop to trade used to report
   * "Running" and then go quiet, because declining to open a position and
   * having no account to open one on produce exactly the same output:
   * nothing. The warning is written at the moment start is pressed, which is
   * the moment the operator is looking.
   */
  it("warns when it is started with no strategy to trade", () => {
    const { events } = applyCommand(desk({ strategies: [], activeStrategyId: "" }), {
      type: "setBotState",
      state: "Running",
    });

    expect(events.map((e) => e.type)).toEqual(["bot.start", "bot.blocked"]);
    expect(events[1]?.severity).toBe("warning");
    expect(events[1]?.message).toContain("No strategy is active");
  });

  it("warns when the selected account is on no strategy", () => {
    const { events } = applyCommand(desk({ strategies: [{ ...STRATEGY, accountIds: [] }] }), {
      type: "setBotState",
      state: "Running",
    });

    expect(events[1]?.type).toBe("bot.blocked");
    expect(events[1]?.message).toContain(ACCOUNT.label);
  });

  it("says nothing extra when the desk is wired up", () => {
    const { events } = applyCommand(desk(), { type: "setBotState", state: "Running" });
    expect(events.map((e) => e.type)).toEqual(["bot.start"]);
  });

  it("does not warn when the bot is being stopped", () => {
    const { events } = applyCommand(desk({ strategies: [], activeStrategyId: "" }), {
      type: "setBotState",
      state: "Stopped",
    });
    expect(events.map((e) => e.type)).toEqual(["bot.stop"]);
  });
});

describe("resetting the desk", () => {
  it("clears the book and the accounts", () => {
    const data = desk({ positions: [POSITION], botState: "Running" });
    const { data: next } = applyCommand(data, { type: "resetDesk" });
    expect(next.positions).toHaveLength(0);
    expect(next.accounts).toHaveLength(0);
    expect(next.botState).toBe("Paused");
  });
});

describe("compliance breaches", () => {
  const breach = {
    ruleKey: "daily-loss-cap" as const,
    name: "Daily loss",
    detail: "over the limit",
    blocking: true,
  };
  const context = {
    accountLabel: "Test Account",
    status: "Review Required" as const,
    providerId: null,
    phase: null,
  };

  it("journals a breach the first time it appears", () => {
    const { data, events } = applyCommand(desk(), {
      type: "syncComplianceBreaches",
      accountId: "acc-1",
      active: [breach],
      context,
    });
    expect(events).toHaveLength(1);
    expect(data.loggedBreaches).toContain("acc-1:daily-loss-cap");
  });

  it("stays silent while the same breach persists", () => {
    const first = applyCommand(desk(), {
      type: "syncComplianceBreaches",
      accountId: "acc-1",
      active: [breach],
      context,
    });
    const second = applyCommand(first.data, {
      type: "syncComplianceBreaches",
      accountId: "acc-1",
      active: [breach],
      context,
    });
    expect(second.events).toHaveLength(0);
  });

  it("logs it again after it clears and comes back", () => {
    const first = applyCommand(desk(), {
      type: "syncComplianceBreaches",
      accountId: "acc-1",
      active: [breach],
      context,
    });
    const cleared = applyCommand(first.data, {
      type: "syncComplianceBreaches",
      accountId: "acc-1",
      active: [],
      context,
    });
    const again = applyCommand(cleared.data, {
      type: "syncComplianceBreaches",
      accountId: "acc-1",
      active: [breach],
      context,
    });
    expect(again.events).toHaveLength(1);
  });
});
