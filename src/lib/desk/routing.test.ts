import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// About other controls, so entries are let through to reach them. The real
// policy is tested in `strategy/retirement.test.ts`.
vi.mock("../strategy/approvals", () => import("../strategy/approvals-fixture"));
vi.mock("../strategy/entry-rules", () => import("../strategy/entry-rules-fixture"));

import { setAllLoops, syncLoops } from "./loops";
import { decideProposal, seedDeskData } from "./reduce";
import {
  eligibilityFor,
  permissiveProvider,
  TEST_OPERATOR,
} from "../sim/admission-fixtures";
import { accountGate } from "../sim/admit";
import type { ProviderPolicy } from "../types";
import { INITIAL_ENGINE_STATE, type Proposal } from "../engine/types";
import type { DeskData } from "./types";
import type {
  BrokerAccount,
  RiskOverrideMap,
  RiskRuleSet,
  StrategyProfile,
} from "../types";

/**
 * D1 — the engine proposes, the desk chooses the account.
 *
 * Master 04B approved strategy-bound account routing, and found that most of
 * it already existed: `StrategyProfile.accountIds` is enforced in the
 * admission gate, and `accountGate` deliberately refuses to fall back to
 * another account when the proposal path's selected account will not do.
 *
 * Phase A1 adds no routing. These tests exist so that it cannot be taken away
 * by accident — they pin the property rather than the implementation, because
 * the implementation is about to grow eligibility and provider gates around
 * it and the property must survive all of them.
 *
 * The strongest case here is the last one. A `Proposal` has no `accountId`
 * field, so the test smuggles one onto the object anyway and shows the desk
 * ignores it. A type that forbids something is a promise to the compiler; a
 * test that forbids it is a promise about what runs.
 */

const NOW = Date.UTC(2026, 11, 15, 12, 0, 0);

/**
 * Pin the system clock to `NOW` as well as the fixtures.
 *
 * `decideProposal` reads `Date.now()` itself to judge expiry and engine
 * liveness, so fixed fixtures against a real clock would only be fixed on
 * one side. Only `Date` is faked; timers and promises are left alone.
 */
beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"], now: NOW });
});
afterEach(() => {
  vi.useRealTimers();
});

const RULES: RiskRuleSet = { ...seedDeskData().defaults };

const PROVIDER = permissiveProvider();
const PROVIDERS = [PROVIDER];

/**
 * An account that is eligible by default.
 *
 * Master 04D made admission check the provider's terms and the account's
 * evidence. This factory applies the overrides first and builds the evidence
 * afterwards, so an account asked for under a different id gets evidence
 * bound to *that* id — evidence does not transfer between accounts, and a
 * factory that bound it to the base id would quietly refuse every ACC2.
 */
const account = (over: Partial<BrokerAccount> = {}): BrokerAccount => {
  const base = baseAccount(over);
  return { ...base, automationEligibility: eligibilityFor(base, PROVIDER) };
};

const baseAccount = (over: Partial<BrokerAccount> = {}): BrokerAccount => ({
  id: "acc-1",
  kind: "broker",
  providerId: PROVIDER.id,
  broker: "Test Broker",
  platform: "MT5",
  label: "Account One",
  mode: "Paper",
  status: "Connected",
  server: "test-server",
  accountId: "0000",
  currency: "USD",
  balance: 10_000,
  equity: 10_000,
  freeMargin: 10_000,
  leverage: 100,
  symbolMap: [],
  enabled: true,
  automationEnabled: true,
  lastUpdate: new Date(NOW).toISOString(),
  ...over,
});

const ACC1 = account();
const ACC2 = account({ id: "acc-2", label: "Account Two" });

const strategy = (over: Partial<StrategyProfile> = {}): StrategyProfile => ({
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
  ...over,
});

interface GateOver {
  accounts?: BrokerAccount[];
  strategies?: StrategyProfile[];
  overrides?: RiskOverrideMap;
  selectedAccountId?: string;
  activeStrategyId?: string;
  providers?: ProviderPolicy[];
  operatorId?: string | null;
}

/** The gate as the proposal path calls it: no fallback. */
function gate(over: GateOver = {}, allowAnyEligibleAccount = false) {
  return accountGate(
    {
      accounts: over.accounts ?? [ACC1, ACC2],
      strategies: over.strategies ?? [strategy()],
      positions: [],
      closedTrades: [],
      defaults: RULES,
      providers: over.providers ?? PROVIDERS,
      operatorId: over.operatorId === undefined ? TEST_OPERATOR : over.operatorId,
      overrides: over.overrides ?? {},
      prices: { XAUUSD: 3750 },
      spreads: { XAUUSD: 20 },
      activeStrategyId: over.activeStrategyId ?? "str-1",
      selectedAccountId: over.selectedAccountId ?? "acc-1",
      now: NOW,
    },
    { allowAnyEligibleAccount },
  );
}

describe("strategy assignment is what authorises an account", () => {
  it("admits the account the strategy is assigned to", () => {
    const g = gate();
    expect(g.kind).toBe("ok");
    expect(g.kind === "ok" && g.account.id).toBe("acc-1");
  });

  it("refuses a strategy assigned to no account at all", () => {
    expect(gate({ strategies: [strategy({ accountIds: [] })] })).toMatchObject({
      kind: "blocked",
      reason: "no-eligible-account",
    });
  });

  it("refuses an account the strategy is not assigned to", () => {
    // acc-2 is selected and perfectly healthy. The strategy does not name it.
    expect(
      gate({ strategies: [strategy({ accountIds: ["acc-1"] })], selectedAccountId: "acc-2" }),
    ).toMatchObject({ kind: "blocked", reason: "no-eligible-account" });
  });

  it("refuses when the active strategy does not exist", () => {
    expect(gate({ activeStrategyId: "str-does-not-exist" })).toMatchObject({
      kind: "blocked",
      reason: "no-strategy",
    });
  });
});

describe("an account must also be enabled and opted in", () => {
  it("refuses a disabled account", () => {
    expect(gate({ accounts: [account({ enabled: false }), ACC2] })).toMatchObject({
      kind: "blocked",
      reason: "no-eligible-account",
    });
  });

  it("refuses an account whose automation switch is off", () => {
    expect(gate({ accounts: [account({ automationEnabled: false }), ACC2] })).toMatchObject({
      kind: "blocked",
      reason: "no-eligible-account",
    });
  });

  it("refuses an account that is not connected", () => {
    expect(gate({ accounts: [account({ status: "Disconnected" }), ACC2] })).toMatchObject({
      kind: "blocked",
      reason: "account-not-connected",
    });
  });
});

describe("the proposal path never falls back to another account", () => {
  it("refuses when the selected account is ineligible, though another is not", () => {
    // Both accounts are assigned, acc-1 is selected and disabled, acc-2 is
    // eligible and idle. The proposal path must still refuse: landing on an
    // account the operator was not looking at, under limits they were not
    // reading, is the silent choice this gate exists to prevent.
    const g = gate({
      accounts: [account({ enabled: false }), ACC2],
      strategies: [strategy({ accountIds: ["acc-1", "acc-2"] })],
      selectedAccountId: "acc-1",
    });
    expect(g).toMatchObject({ kind: "blocked", reason: "no-eligible-account" });
  });

  it("refuses when the selected account is not assigned, though another is", () => {
    const g = gate({
      strategies: [strategy({ accountIds: ["acc-2"] })],
      selectedAccountId: "acc-1",
    });
    expect(g).toMatchObject({ kind: "blocked", reason: "no-eligible-account" });
  });

  it("is the one behaviour the generator does differently, on purpose", () => {
    // Same state, fallback allowed: the generator amusing itself with modelled
    // setups may use another eligible account. This asymmetry is deliberate
    // and documented in accountGate; the test states it so that making the
    // two paths agree is a visible decision rather than a tidy-up.
    const over: GateOver = {
      accounts: [account({ enabled: false }), ACC2],
      strategies: [strategy({ accountIds: ["acc-1", "acc-2"] })],
      selectedAccountId: "acc-1",
    };
    expect(gate(over, false)).toMatchObject({ kind: "blocked" });
    const generator = gate(over, true);
    expect(generator.kind).toBe("ok");
    expect(generator.kind === "ok" && generator.account.id).toBe("acc-2");
  });
});

describe("the resolved account's own limits are the ones applied", () => {
  it("resolves rules against the account that was chosen, not the desk default", () => {
    const g = gate({
      overrides: { "account:acc-1": { dailyLossLimit: 111 } },
    });
    expect(g.kind === "ok" && g.rules.dailyLossLimit).toBe(111);
  });

  it("does not apply another account's override", () => {
    const g = gate({
      overrides: { "account:acc-2": { dailyLossLimit: 111 } },
    });
    expect(g.kind === "ok" && g.rules.dailyLossLimit).toBe(RULES.dailyLossLimit);
  });
});

/* ------------------------------------------------ the proposal cannot route */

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
  const base = seedDeskData();
  return withLoops(
    {
      ...base,
      providers: PROVIDERS,
      accounts: [ACC1, ACC2],
      strategies: [strategy()],
      defaults: RULES,
      activeStrategyId: "str-1",
      selectedAccountId: "acc-1",
      botState: "Running",
      simPrices: { XAUUSD: 3750 },
      engine: { ...INITIAL_ENGINE_STATE, ...base.engine, bound: true, lastSeenAt: NOW },
      ...over,
    },
    NOW,
  );
}

function proposal(over: Partial<Proposal> = {}): Proposal {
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
    createdAt: NOW,
    expiresAt: NOW + 60_000,
    ...over,
  };
}

const send = (data: DeskData, p: Proposal) =>
  decideProposal(data, {
    type: "ingestProposal",
    proposal: p,
    receivedAt: NOW,
    deskId: "desk-1",
  });

describe("a proposal cannot choose the account it lands on", () => {
  it("opens on the desk's resolved account", () => {
    const { result, record } = send(desk(), proposal());
    expect(record.outcome.kind).toBe("accepted");
    expect(result.data.positions[0]!.accountId).toBe("acc-1");
  });

  it("ignores an accountId smuggled onto the proposal", () => {
    // `Proposal` has no accountId, by design. This sends one anyway, naming
    // the account the desk did NOT resolve, and the position must still open
    // on acc-1. If routing ever starts reading a field off the proposal, this
    // is the test that fails.
    const smuggled = { ...proposal(), accountId: "acc-2" } as Proposal;
    const { result, record } = send(desk(), smuggled);
    expect(record.outcome.kind).toBe("accepted");
    expect(result.data.positions[0]!.accountId).toBe("acc-1");
  });

  it("ignores a smuggled accountId even when that account is also assigned", () => {
    const data = desk({ strategies: [strategy({ accountIds: ["acc-1", "acc-2"] })] });
    const smuggled = { ...proposal(), accountId: "acc-2" } as Proposal;
    const { result } = send(data, smuggled);
    expect(result.data.positions[0]!.accountId).toBe("acc-1");
  });

  it("does not let the engine's strategyId pick a desk strategy", () => {
    // The engine's strategyId is a label recorded on the position's origin,
    // not a selector. The desk routes by its own activeStrategyId.
    const data = desk({
      strategies: [strategy({ id: "str-1", accountIds: ["acc-1"] })],
      activeStrategyId: "str-1",
    });
    const { result } = send(data, proposal({ strategyId: "str-nonexistent" }));
    expect(result.data.positions[0]!.accountId).toBe("acc-1");
    expect(result.data.positions[0]!.origin?.engineStrategyId).toBe("str-nonexistent");
  });

  it("refuses outright when the desk's own strategy names no account", () => {
    const data = desk({ strategies: [strategy({ accountIds: [] })] });
    const { result, record } = send(data, proposal());
    expect(record.outcome.kind).toBe("rejected");
    expect(result.data.positions).toHaveLength(0);
  });

  it("lands on the assigned account whatever the operator has selected", () => {
    /**
     * The UI selection is not the destination. (Master 04F §3.)
     *
     * Before A4 this test asserted the opposite half of the same rule: the
     * proposal landed on `selectedAccountId` or nowhere, so a strategy
     * assigned to `acc-2` with `acc-1` selected refused. A4 makes the
     * selection view state and the assignment the authority, so the correct
     * assertion is now that the selection has *no* effect — the same desk
     * routes to `acc-2` whichever account is selected, and never to the
     * selected-but-unassigned one.
     */
    const assigned = { strategies: [strategy({ accountIds: ["acc-2"] })] };

    const viaOne = send(desk({ ...assigned, selectedAccountId: "acc-1" }), proposal());
    const viaTwo = send(desk({ ...assigned, selectedAccountId: "acc-2" }), proposal());

    for (const r of [viaOne, viaTwo]) {
      expect((r.record.accounts ?? []).map((a) => a.accountId)).toEqual(["acc-2"]);
      expect(r.result.data.positions.every((p) => p.accountId === "acc-2")).toBe(true);
    }
    // And the selection genuinely made no difference to the verdict.
    expect(viaOne.record.outcome.kind).toBe(viaTwo.record.outcome.kind);
  });

  it("never opens on an account that is assigned to nothing", () => {
    const data = desk({ strategies: [strategy({ accountIds: ["acc-2"] })] });
    const { result } = send(data, proposal());
    expect(result.data.positions.filter((p) => p.accountId === "acc-1")).toHaveLength(0);
  });
});
