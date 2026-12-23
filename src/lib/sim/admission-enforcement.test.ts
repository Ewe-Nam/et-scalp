/**
 * Master 04D, Phase A2: automation eligibility and provider enforcement.
 *
 * These exercise the production admission functions — `accountGate`,
 * `generateSignals`, `admitProposal` — rather than mocking
 * `automationPermitted()`. The point of the phase is that the gate is wired
 * into the real path, and a test that stubs the gate out would pass whether
 * or not the wiring exists.
 */

import { describe, expect, it, vi } from "vitest";

// About other controls, so entries are let through to reach them. The real
// policy is tested in `strategy/retirement.test.ts`.
vi.mock("../strategy/approvals", () => import("../strategy/approvals-fixture"));
vi.mock("../strategy/entry-rules", () => import("../strategy/entry-rules-fixture"));

import { setAllLoops, syncLoops } from "../desk/loops";
import { accountGate } from "./admit";
import { generateSignals } from "./signals";
import { admitProposal } from "../desk/engine";
import { advance, applyCommand, seedDeskData } from "../desk/reduce";
import { SEED_PROVIDERS } from "../compliance/providers";
import {
  eligibilityFor,
  eligibleAccount,
  evidenceFor,
  permissiveProvider,
  TEST_OPERATOR,
} from "./admission-fixtures";
import { INITIAL_ENGINE_STATE, type Proposal } from "../engine/types";
import { book, OPEN_CONFIG, series } from "../strategy/candle-fixtures";
import { APPROVED_PAPER_PARAMETERS } from "../strategy/parameters";
import type { DeskData } from "../desk/types";
import type {
  BrokerAccount,
  SimulatedPosition,
  ProviderPolicy,
  RiskRuleSet,
  StrategyProfile,
} from "../types";

const NOW = Date.UTC(2026, 11, 21, 12, 0, 0);
const ALWAYS = () => 0;

const RULES: RiskRuleSet = { ...seedDeskData().defaults };

const BASE: BrokerAccount = {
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
  ...OPEN_CONFIG,
  id: "str-1",
  name: "Test Strategy",
  accountIds: ["acc-1"],
  updatedAt: new Date(NOW).toISOString(),
};

const { account: ELIGIBLE, providers: PROVIDERS } = eligibleAccount(BASE);

/** The gate as the signal path calls it. */
function gate(
  account: BrokerAccount,
  over: { providers?: ProviderPolicy[]; operatorId?: string | null } = {},
) {
  return accountGate(
    {
      accounts: [account],
      strategies: [STRATEGY],
      positions: [],
      closedTrades: [],
      defaults: RULES,
      overrides: {},
      prices: { XAUUSD: 3750 },
      spreads: { XAUUSD: 20 },
      activeStrategyId: STRATEGY.id,
      selectedAccountId: account.id,
      now: NOW,
      providers: over.providers ?? PROVIDERS,
      operatorId: over.operatorId === undefined ? TEST_OPERATOR : over.operatorId,
    },
    { allowAnyEligibleAccount: true },
  );
}

/** The refusal reason, or the gate kind when it did not block. */
function refusal(account: BrokerAccount, over = {}) {
  const g = gate(account, over);
  return g.kind === "blocked" ? (g.refusal ?? g.reason) : g.kind;
}

/* ============================================================ eligibility */

describe("the eligibility record", () => {
  it("refuses an account with no eligibility record at all", () => {
    const { automationEligibility: _drop, ...without } = ELIGIBLE;
    expect(refusal(without as BrokerAccount)).toBe("eligibility-missing");
  });

  it("refuses an unverified eligibility record", () => {
    const account = {
      ...ELIGIBLE,
      automationEligibility: { ...ELIGIBLE.automationEligibility!, verified: false },
    };
    // The resolver reports the sharper fault: a record marked verified:false
    // that still carries a verifier and a date contradicts itself.
    expect(refusal(account)).toBe("eligibility-contradictory");
  });

  it("refuses an expired eligibility record", () => {
    const account = {
      ...ELIGIBLE,
      automationEligibility: {
        ...ELIGIBLE.automationEligibility!,
        expiresAt: new Date(NOW - 1000).toISOString(),
      },
    };
    expect(refusal(account)).toBe("eligibility-expired");
  });

  it("refuses a malformed eligibility record", () => {
    const account = {
      ...ELIGIBLE,
      // A posture outside the known set. Not a value the UI can produce, which
      // is the point: a record that got there another way is still refused.
      automationEligibility: {
        ...ELIGIBLE.automationEligibility!,
        posture: "probably-fine" as never,
      },
    };
    expect(refusal(account)).toBe("eligibility-malformed");
  });

  it("refuses a contradictory eligibility record", () => {
    const account = {
      ...ELIGIBLE,
      // Verified, with nobody who verified it.
      automationEligibility: {
        ...ELIGIBLE.automationEligibility!,
        verified: true,
        verifiedBy: "",
      },
    };
    const r = refusal(account);
    expect(["eligibility-contradictory", "eligibility-malformed"]).toContain(r);
  });

  it("permits a valid record only once every other gate also passes", () => {
    expect(gate(ELIGIBLE).kind).toBe("ok");
    // Same record, one unrelated gate failing: still refused.
    expect(gate({ ...ELIGIBLE, status: "Disconnected" }).kind).toBe("blocked");
  });

  it("refuses when there is no authenticated operator", () => {
    const fn = withProvider("fundednext");
    // One reason whether or not the provider states restrictions: the desk
    // cannot say whose desk it is, so it refuses before reading the record.
    expect(refusal(fn.account, { providers: SEED_PROVIDERS, operatorId: null })).toBe(
      "account-unidentified",
    );
  });

  it("refuses evidence that belongs to another account", () => {
    const fn = withProvider("fundednext");
    const strayed = {
      ...fn.account,
      automationEligibility: {
        ...fn.account.automationEligibility!,
        verifiedRestrictions: fn.account.automationEligibility!.verifiedRestrictions!.map((e) => ({
          ...e,
          accountId: "some-other-account",
        })),
      },
    };
    expect(refusal(strayed, { providers: SEED_PROVIDERS })).toBe("restriction-evidence-mismatched");
  });

  it("refuses evidence that belongs to another provider", () => {
    const fn = withProvider("fundednext");
    const strayed = {
      ...fn.account,
      automationEligibility: {
        ...fn.account.automationEligibility!,
        verifiedRestrictions: fn.account.automationEligibility!.verifiedRestrictions!.map((e) => ({
          ...e,
          providerId: "xm",
        })),
      },
    };
    expect(refusal(strayed, { providers: SEED_PROVIDERS })).toBe("restriction-evidence-mismatched");
  });

  it("refuses an unidentified operator even where the provider states no restrictions", () => {
    // The sharp case. With no restrictions there is no evidence to attribute,
    // so a gate that only checked the operator while reading evidence would
    // admit this. Eligibility is an operator-scoped claim either way.
    expect(refusal(ELIGIBLE, { operatorId: null })).toBe("account-unidentified");
  });

  it("never lets acknowledgement alone resolve a restriction", () => {
    const fn = withProvider("fundednext");
    const acknowledgedOnly = {
      ...fn.account,
      automationEligibility: {
        ...fn.account.automationEligibility!,
        // Every restriction ticked as read, none of them evidenced.
        verifiedRestrictions: [],
      },
    };
    expect(refusal(acknowledgedOnly, { providers: SEED_PROVIDERS })).toBe(
      "restriction-unverified",
    );
  });
});

/** An account declared on one of the real seeded providers, fully evidenced. */
function withProvider(
  providerId: string,
  over: Partial<BrokerAccount> = {},
): { account: BrokerAccount; policy: ProviderPolicy } {
  const policy = SEED_PROVIDERS.find((p) => p.id === providerId)!;
  const declared: BrokerAccount = { ...BASE, ...over, providerId };
  return {
    policy,
    account: { ...declared, automationEligibility: eligibilityFor(declared, policy) },
  };
}

/* ====================================================== provider policies */

describe("provider policy", () => {
  it("keeps XM manual-only even with full evidence on MT5", () => {
    const xm = withProvider("xm", { platform: "MT5" });
    // Evidence resolves the restrictions; the platform posture still refuses.
    // MT5 support is not consent, and this is the gate that says so.
    expect(refusal(xm.account, { providers: SEED_PROVIDERS })).toBe("platform-restricted");
  });

  it("enforces FundedNext's disputed restrictions rather than waiving them", () => {
    const fn = withProvider("fundednext");
    const unevidenced = {
      ...fn.account,
      automationEligibility: {
        ...fn.account.automationEligibility!,
        verifiedRestrictions: fn.account.automationEligibility!.verifiedRestrictions!.filter(
          (e) => e.key !== "account-eligibility-review",
        ),
      },
    };
    // The disputed term is the one dropped, and it still refuses.
    expect(refusal(unevidenced, { providers: SEED_PROVIDERS })).toBe("restriction-unverified");
  });

  it("evaluates Exness REST and MT5 terminal as different permissions", () => {
    const rest = withProvider("exness", { transport: "exness-rest" });
    const terminal = withProvider("exness", { transport: "mt5-terminal" });

    // Same provider, same account shape, fully evidenced either way. The
    // transport is the only difference, and it changes the answer.
    expect(gate(rest.account, { providers: SEED_PROVIDERS }).kind).toBe("ok");
    expect(refusal(terminal.account, { providers: SEED_PROVIDERS })).toBe("transport-restricted");
  });

  it("refuses Exness REST without account-specific permission evidence", () => {
    const rest = withProvider("exness", { transport: "exness-rest" });
    const stripped = {
      ...rest.account,
      automationEligibility: {
        ...rest.account.automationEligibility!,
        verifiedRestrictions: [],
      },
    };
    // Provider-level REST capability is not account-level permission.
    expect(refusal(stripped, { providers: SEED_PROVIDERS })).toBe("restriction-unverified");
  });

  it("refuses an unknown provider", () => {
    const account = { ...ELIGIBLE, providerId: "a-broker-we-know-nothing-about" };
    expect(refusal(account, { providers: SEED_PROVIDERS })).toBe("provider-unknown");
  });

  it("refuses everything when the provider registry is empty", () => {
    expect(refusal(ELIGIBLE, { providers: [] })).toBe("provider-unknown");
  });

  it("refuses an Exness account that names no transport", () => {
    const none = withProvider("exness");
    expect(refusal(none.account, { providers: SEED_PROVIDERS })).toBe("transport-undeclared");
  });

  it("refuses an account that declares no provider at all", () => {
    expect(refusal({ ...ELIGIBLE, providerId: null })).toBe("provider-undeclared");
  });
});

/* ========================================================== risk override */

describe("risk override safety", () => {
  /** An override the resolver will reject rather than apply. */
  const malformed = { riskPerTrade: -5, maxOpenPositions: "lots" as never };

  it("refuses automation when the effective risk configuration is unsafe", () => {
    const g = accountGate(
      {
        accounts: [ELIGIBLE],
        strategies: [STRATEGY],
        positions: [],
        closedTrades: [],
        defaults: RULES,
        overrides: { "account:acc-1": malformed },
        prices: { XAUUSD: 3750 },
        spreads: { XAUUSD: 20 },
        activeStrategyId: STRATEGY.id,
        selectedAccountId: "acc-1",
        now: NOW,
        providers: PROVIDERS,
        operatorId: TEST_OPERATOR,
      },
      { allowAnyEligibleAccount: true },
    );
    expect(g.kind).toBe("blocked");
    if (g.kind === "blocked") {
      expect(g.reason).toBe("unsafe-risk-config");
      // The operator is told which scope to open, not just that something broke.
      expect(g.detail).toContain("account");
    }
  });

  it("refuses rather than falling through to the looser scope underneath", () => {
    // This is the regression that matters. The resolver still returns a
    // complete rule set when it rejects a patch, so without the safety check
    // the account would trade on the *global* defaults — limits nobody chose.
    const g = gate(ELIGIBLE);
    expect(g.kind).toBe("ok");

    const unsafe = accountGate(
      {
        accounts: [ELIGIBLE],
        strategies: [STRATEGY],
        positions: [],
        closedTrades: [],
        defaults: RULES,
        overrides: { "account:acc-1": malformed },
        prices: { XAUUSD: 3750 },
        spreads: { XAUUSD: 20 },
        activeStrategyId: STRATEGY.id,
        selectedAccountId: "acc-1",
        now: NOW,
        providers: PROVIDERS,
        operatorId: TEST_OPERATOR,
      },
      { allowAnyEligibleAccount: true },
    );
    expect(unsafe.kind).not.toBe("ok");
  });

  it("keeps a valid higher-priority override in force", () => {
    const g = accountGate(
      {
        accounts: [ELIGIBLE],
        strategies: [STRATEGY],
        positions: [],
        closedTrades: [],
        defaults: RULES,
        overrides: { "account:acc-1": { riskPerTrade: 0.25 } },
        prices: { XAUUSD: 3750 },
        spreads: { XAUUSD: 20 },
        activeStrategyId: STRATEGY.id,
        selectedAccountId: "acc-1",
        now: NOW,
        providers: PROVIDERS,
        operatorId: TEST_OPERATOR,
      },
      { allowAnyEligibleAccount: true },
    );
    expect(g.kind).toBe("ok");
    if (g.kind === "ok") expect(g.rules.riskPerTrade).toBe(0.25);
  });

  it("leaves an existing valid configuration calculating exactly as before", () => {
    const g = gate(ELIGIBLE);
    expect(g.kind).toBe("ok");
    if (g.kind === "ok") expect(g.rules).toEqual(RULES);
  });

  it("refuses a malformed symbol-scoped override too", () => {
    const signals = generateSignals({
      accounts: [ELIGIBLE],
      strategies: [STRATEGY],
      positions: [],
      closedTrades: [],
      defaults: RULES,
      overrides: { "symbol:XAUUSD": malformed },
      prices: { XAUUSD: 3750 },
      spreads: { XAUUSD: 20 },
      activeStrategyId: STRATEGY.id,
      selectedAccountId: "acc-1",
      now: NOW,
      providers: PROVIDERS,
      operatorId: TEST_OPERATOR,
      feed: "simulated",
      candles: book(series("pullback", { now: NOW })),
      parameters: APPROVED_PAPER_PARAMETERS,
    });
    expect(signals.opened).toHaveLength(0);
  });
});

/* ======================================================= entry-path parity */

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
      accounts: [ELIGIBLE],
      strategies: [STRATEGY],
      defaults: RULES,
      activeStrategyId: STRATEGY.id,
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
    proposalId: "prop-1",
    deskId: TEST_OPERATOR,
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

function send(data: DeskData, p: Proposal = proposal()) {
  return admitProposal({
    data,
    proposal: p,
    deskId: TEST_OPERATOR,
    prices: { XAUUSD: 3750 },
    spreads: { XAUUSD: 20 },
    receivedAt: NOW,
    now: NOW,
  });
}

/** The same account, with its eligibility record taken away. */
const INELIGIBLE: BrokerAccount = (() => {
  const { automationEligibility: _drop, ...rest } = ELIGIBLE;
  return rest as BrokerAccount;
})();

describe("both entry paths enforce the same decision", () => {
  const signalsFor = (accounts: BrokerAccount[]) =>
    generateSignals({
      accounts,
      strategies: [STRATEGY],
      positions: [],
      closedTrades: [],
      defaults: RULES,
      overrides: {},
      prices: { XAUUSD: 3750 },
      spreads: { XAUUSD: 20 },
      activeStrategyId: STRATEGY.id,
      selectedAccountId: "acc-1",
      now: NOW,
      providers: PROVIDERS,
      operatorId: TEST_OPERATOR,
      feed: "simulated",
      candles: book(series("pullback", { now: NOW })),
      parameters: APPROVED_PAPER_PARAMETERS,
    });

  it("the signal generator cannot bypass eligibility", () => {
    expect(signalsFor([ELIGIBLE]).opened.length).toBeGreaterThan(0);
    expect(signalsFor([INELIGIBLE]).opened).toHaveLength(0);
  });

  it("an engine proposal cannot bypass eligibility", () => {
    const ok = send(desk());
    expect(ok.record.outcome.kind).toBe("accepted");

    const refused = send(desk({ accounts: [INELIGIBLE] }));
    expect(refused.record.outcome.kind).toBe("rejected");
  });

  it("both paths refuse the same account for the same stated reason", () => {
    const viaProposal = send(desk({ accounts: [INELIGIBLE] }));
    expect(viaProposal.record.outcome.kind).toBe("rejected");
    if (viaProposal.record.outcome.kind === "rejected") {
      expect(viaProposal.record.outcome.reason).toBe("automation-not-permitted");
      expect(viaProposal.record.outcome.control).toBe("eligibility-missing");
    }
    // And the gate the signal path uses says the same thing.
    expect(refusal(INELIGIBLE)).toBe("eligibility-missing");
  });

  it("does not fall back to another account when the selected one is ineligible", () => {
    const other = eligibleAccount({ ...BASE, id: "acc-2", label: "Other" }).account;
    const strategy = { ...STRATEGY, accountIds: ["acc-1", "acc-2"] };
    const r = generateSignals({
      accounts: [INELIGIBLE, other],
      strategies: [strategy],
      positions: [],
      closedTrades: [],
      defaults: RULES,
      overrides: {},
      prices: { XAUUSD: 3750 },
      spreads: { XAUUSD: 20 },
      activeStrategyId: strategy.id,
      selectedAccountId: "acc-1",
      now: NOW,
      providers: PROVIDERS,
      operatorId: TEST_OPERATOR,
      feed: "simulated",
      candles: book(series("pullback", { now: NOW })),
      parameters: APPROVED_PAPER_PARAMETERS,
    });
    // acc-2 is eligible and assigned, and must NOT be used as a substitute
    // for the account the operator actually selected.
    expect(r.opened).toHaveLength(0);
  });

  it("the engine cannot choose a different account by changing proposal fields", () => {
    /**
     * The property is unchanged by Phase A4; the proof is stronger.
     *
     * Before A4 this leaned on `selectedAccountId` being the ineligible
     * account, so a proposal naming the eligible one was refused. That
     * worked, but it proved the selection won rather than that the proposal
     * lost. A4 removes the selection from routing entirely, so the direct
     * assertion is now available and is the one made here: adding an
     * `accountId` to the proposal changes **nothing at all** about the
     * decision — same verdict, same destination set, same per-account
     * outcomes. A field the desk does not read cannot be a lever.
     */
    const other = eligibleAccount({ ...BASE, id: "acc-2", label: "Other" }).account;
    const build = () =>
      desk({
        accounts: [INELIGIBLE, other],
        strategies: [{ ...STRATEGY, accountIds: ["acc-1", "acc-2"] }],
      });

    const plain = send(build(), proposal());
    const named = send(build(), proposal({ accountId: "acc-2" } as Partial<Proposal>));

    expect(named.record.outcome).toEqual(plain.record.outcome);
    expect(named.record.accounts).toEqual(plain.record.accounts);

    // And the ineligible account is still refused, on its own line.
    const mine = (named.record.accounts ?? []).find((a) => a.accountId === "acc-1");
    expect(mine?.outcome.kind).toBe("rejected");
  });
});

/* ====================================================== existing positions */

describe("positions already open", () => {
  const open: SimulatedPosition = {
    id: "pos-1",
    ticket: "T-1",
    accountId: "acc-1",
    symbol: "XAUUSD",
    direction: "long",
    lots: 0.1,
    initialLots: 0.1,
    entryPrice: 3740,
    currentPrice: 3750,
    stopLoss: 3700,
    takeProfits: [{ label: "TP1", price: 3800, closePercent: 100, hit: false }],
    openedAt: new Date(NOW - 60_000).toISOString(),
    status: "Open",
    orderType: "Market",
    strategyId: STRATEGY.id,
    pipValue: 10,
    pipSize: 0.1,
    spreadPoints: 20,
    slippagePoints: 0,
    markedToMarket: true,
  };

  it("refuses a new entry while eligibility is refused", () => {
    const r = send(desk({ accounts: [INELIGIBLE], positions: [open] }));
    expect(r.record.outcome.kind).toBe("rejected");
  });

  it("keeps managing an open position on an ineligible account", () => {
    const data = desk({ accounts: [INELIGIBLE], positions: [open] });
    const stepped = advance(data, NOW + 1000, ALWAYS, TEST_OPERATOR);
    // Still there, still being marked. The gate controls admission of new
    // positions, not the lifecycle of the ones already on the book.
    expect(stepped.data.positions.map((p) => p.id)).toContain("pos-1");
  });

  it("can still close an open position on an ineligible account", () => {
    const data = desk({ accounts: [INELIGIBLE], positions: [open] });
    const closed = applyCommand(
      data,
      { type: "closePosition", id: "pos-1" },
      { operatorId: TEST_OPERATOR, now: NOW + 2000 },
    );
    expect(closed.data.positions.find((p) => p.id === "pos-1")).toBeUndefined();
  });

  it("opens nothing new while the account is refused", () => {
    const data = desk({ accounts: [INELIGIBLE], positions: [open] });
    const stepped = advance(data, NOW + 1000, ALWAYS, TEST_OPERATOR);
    expect(stepped.data.positions).toHaveLength(1);
  });
});

/* ============================================================== regression */

describe("regression", () => {
  it("still opens for a genuinely eligible single-account desk", () => {
    const r = generateSignals({
      accounts: [ELIGIBLE],
      strategies: [STRATEGY],
      positions: [],
      closedTrades: [],
      defaults: RULES,
      overrides: {},
      prices: { XAUUSD: 3750 },
      spreads: { XAUUSD: 20 },
      activeStrategyId: STRATEGY.id,
      selectedAccountId: "acc-1",
      now: NOW,
      providers: PROVIDERS,
      operatorId: TEST_OPERATOR,
      feed: "simulated",
      candles: book(series("pullback", { now: NOW })),
      parameters: APPROVED_PAPER_PARAMETERS,
    });
    expect(r.opened.length).toBeGreaterThan(0);
    expect(r.opened[0].accountId).toBe("acc-1");
  });

  it("leaves the operator's own switches enforced as before", () => {
    expect(gate({ ...ELIGIBLE, enabled: false }).kind).toBe("blocked");
    expect(gate({ ...ELIGIBLE, automationEnabled: false }).kind).toBe("blocked");
  });

  it("refuses a desk whose owner was never established", () => {
    // `advance` defaults its operator to null, and that default is a refusal.
    const stepped = advance(desk(), NOW, ALWAYS);
    expect(stepped.data.positions).toHaveLength(0);
  });

  it("still accepts a proposal on an eligible desk, unchanged", () => {
    const r = send(desk());
    expect(r.record.outcome.kind).toBe("accepted");
  });
});
