/**
 * Master 04E — Phase A3: strategy assignments and configuration fingerprints.
 *
 * Exercises the production model, reducer and derived view. The fingerprint
 * is asynchronous because `crypto.subtle.digest` is, so the tests await it
 * exactly as the Durable Object does.
 */

import { describe, expect, it } from "vitest";
import {
  canonicalizeConfig,
  cloneConfig,
  configFromStrategy,
  FINGERPRINT_VERSION,
  fingerprintConfig,
  verifyFingerprint,
  type StrategyAssignment,
  type StrategyAssignmentConfig,
} from "./assignment";
import {
  applyDuplicateBlocks,
  assignmentUsable,
  derivedAccountIds,
  duplicateFingerprints,
  legacyAssignments,
  requiresDistinctConfigs,
  withDerivedAccountIds,
} from "./assignments-view";
import { applyCommand, seedDeskData } from "../desk/reduce";
import { SEED_PROVIDERS } from "../compliance/providers";
import { eligibleAccount, TEST_OPERATOR } from "../sim/admission-fixtures";
import type { BrokerAccount, ProviderPolicy, StrategyProfile } from "../types";
import type { CommandContext, DeskData } from "../desk/types";

const NOW = Date.UTC(2026, 11, 21, 18, 0, 0);
const AT = new Date(NOW).toISOString();

const CONFIG: StrategyAssignmentConfig = {
  kind: "momentum-pullback",
  symbols: ["XAUUSD", "EURUSD"],
  direction: "both",
  timeframe: "5m",
  sessions: ["London", "New York"],
  customWindow: { enabled: false, start: "08:00", end: "17:00" },
  trendFilter: true,
  volatilityFilter: false,
  spreadLimitPoints: 20,
  cooldownSeconds: 60,
  newsBlackout: true,
  entrySensitivity: 5,
};

const STRATEGY: StrategyProfile = {
  ...seedDeskData().strategies[0],
  id: "str-1",
  name: "Test Strategy",
  accountIds: [],
  symbols: ["XAUUSD", "EURUSD"],
  // Stated rather than inherited: the seeded profile does not carry every
  // field, and a fixture that silently holds `undefined` would be testing
  // the canonicaliser's error path by accident.
  kind: "momentum-pullback",
  direction: "both",
  timeframe: "5m",
  sessions: ["London", "New York"],
  customWindow: { enabled: false, start: "08:00", end: "17:00" },
  trendFilter: true,
  volatilityFilter: false,
  spreadLimitPoints: 20,
  cooldownSeconds: 60,
  newsBlackout: true,
  entrySensitivity: 5,
};

const assignment = (over: Partial<StrategyAssignment> = {}): StrategyAssignment => ({
  id: "asg-1",
  strategyId: "str-1",
  accountId: "acc-1",
  config: cloneConfig(CONFIG),
  configFingerprint: `${FINGERPRINT_VERSION}:deadbeef`,
  enabled: true,
  compliance: { blocks: [], evaluatedAt: AT },
  createdAt: AT,
  updatedAt: AT,
  ...over,
});

/* ========================================================= fingerprinting */

describe("configuration fingerprints", () => {
  it("is stable across property insertion order", async () => {
    // Same configuration, built back to front.
    const reversed = Object.fromEntries(
      Object.entries(CONFIG).reverse(),
    ) as unknown as StrategyAssignmentConfig;
    expect(await fingerprintConfig(reversed)).toBe(await fingerprintConfig(CONFIG));
  });

  it("changes when a material parameter changes", async () => {
    const base = await fingerprintConfig(CONFIG);
    for (const patch of [
      { spreadLimitPoints: 21 },
      { cooldownSeconds: 61 },
      { entrySensitivity: 6 },
      { direction: "long" as const },
      { timeframe: "1m" as const },
      { kind: "breakout" as const },
      { trendFilter: false },
      { volatilityFilter: true },
      { newsBlackout: false },
      { sessions: ["London"] as StrategyAssignmentConfig["sessions"] },
      { symbols: ["XAUUSD"] },
      { customWindow: { enabled: true, start: "08:00", end: "17:00" } },
    ]) {
      expect(await fingerprintConfig({ ...CONFIG, ...patch })).not.toBe(base);
    }
  });

  it("treats symbols and sessions as sets, not sequences", async () => {
    // Documented semantics: order is how the operator ticked boxes, not a
    // difference in configuration.
    const base = await fingerprintConfig(CONFIG);
    expect(await fingerprintConfig({ ...CONFIG, symbols: ["EURUSD", "XAUUSD"] })).toBe(base);
    expect(
      await fingerprintConfig({ ...CONFIG, sessions: ["New York", "London"] }),
    ).toBe(base);
    // And a duplicate entry is the same set.
    expect(
      await fingerprintConfig({ ...CONFIG, symbols: ["XAUUSD", "EURUSD", "XAUUSD"] }),
    ).toBe(base);
  });

  it("ignores non-material metadata, because it is not in the config at all", async () => {
    // Name, preset, id and updatedAt live on the strategy, never the config.
    const a = configFromStrategy({ ...STRATEGY, name: "One", preset: "Balanced" });
    const b = configFromStrategy({ ...STRATEGY, name: "Two", preset: "Custom" });
    expect(await fingerprintConfig(a)).toBe(await fingerprintConfig(b));
  });

  it("normalises -0 to 0", async () => {
    expect(await fingerprintConfig({ ...CONFIG, spreadLimitPoints: -0 })).toBe(
      await fingerprintConfig({ ...CONFIG, spreadLimitPoints: 0 }),
    );
  });

  it("carries its version, and the version is part of the hashed form", async () => {
    const fp = await fingerprintConfig(CONFIG);
    expect(fp).not.toBeNull();
    expect(fp!.startsWith(`${FINGERPRINT_VERSION}:`)).toBe(true);
    // 64 hex characters of SHA-256 after the prefix.
    expect(fp!.slice(FINGERPRINT_VERSION.length + 1)).toMatch(/^[0-9a-f]{64}$/);
    expect(canonicalizeConfig(CONFIG)).toMatchObject({ ok: true });
    if (canonicalizeConfig(CONFIG).ok) {
      const { canonical } = canonicalizeConfig(CONFIG) as { ok: true; canonical: string };
      expect(canonical).toContain(FINGERPRINT_VERSION);
    }
  });

  it("refuses to fingerprint a malformed configuration", async () => {
    const bad: unknown[] = [
      null,
      "nope",
      [],
      { ...CONFIG, entrySensitivity: 11 },
      { ...CONFIG, entrySensitivity: Number.NaN },
      { ...CONFIG, spreadLimitPoints: -1 },
      { ...CONFIG, cooldownSeconds: Number.POSITIVE_INFINITY },
      { ...CONFIG, direction: "sideways" },
      { ...CONFIG, timeframe: "4h" },
      { ...CONFIG, kind: "vibes" },
      { ...CONFIG, sessions: ["Lagos"] },
      { ...CONFIG, symbols: [""] },
      { ...CONFIG, trendFilter: "yes" },
      { ...CONFIG, customWindow: { enabled: false, start: "25:00", end: "17:00" } },
      { ...CONFIG, customWindow: null },
    ];
    for (const b of bad) {
      expect(canonicalizeConfig(b).ok).toBe(false);
      expect(await fingerprintConfig(b)).toBeNull();
    }
  });

  it("rejects an unsupported field rather than hashing around it", () => {
    const check = canonicalizeConfig({ ...CONFIG, lotSize: 5 });
    expect(check.ok).toBe(false);
    if (!check.ok) expect(check.issues.join(" ")).toContain("lotSize");
  });

  it("detects a tampered stored fingerprint", async () => {
    const good = (await fingerprintConfig(CONFIG))!;
    expect(await verifyFingerprint(CONFIG, good)).toBe("valid");
    // Same config, someone edited the stored hash.
    expect(await verifyFingerprint(CONFIG, `${FINGERPRINT_VERSION}:${"0".repeat(64)}`)).toBe(
      "mismatch",
    );
    // Config edited underneath a fingerprint that was once correct.
    expect(await verifyFingerprint({ ...CONFIG, entrySensitivity: 9 }, good)).toBe("mismatch");
    // Made by another version of the algorithm.
    expect(await verifyFingerprint(CONFIG, `a0.0:${good.split(":")[1]}`)).toBe("version");
    expect(await verifyFingerprint({ ...CONFIG, direction: "nope" }, good)).toBe("malformed");
  });
});

/* =============================================================== the model */

const BASE_ACCOUNT: BrokerAccount = {
  id: "acc-1",
  kind: "broker",
  providerId: null,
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
  leverage: 500,
  symbolMap: [],
  enabled: true,
  automationEnabled: true,
  lastUpdate: AT,
};

const { account: ACC1, providers: PROVIDERS } = eligibleAccount(BASE_ACCOUNT);
const { account: ACC2 } = eligibleAccount({ ...BASE_ACCOUNT, id: "acc-2", label: "Account Two" });

function desk(over: Partial<DeskData> = {}): DeskData {
  return {
    ...seedDeskData(),
    providers: PROVIDERS,
    accounts: [ACC1, ACC2],
    strategies: [STRATEGY],
    activeStrategyId: STRATEGY.id,
    selectedAccountId: "acc-1",
    ...over,
  };
}

/** The context the Durable Object builds: server operator, server hash. */
async function ctxFor(config: StrategyAssignmentConfig): Promise<CommandContext> {
  return {
    operatorId: TEST_OPERATOR,
    now: NOW,
    assignmentFingerprint: await fingerprintConfig(config),
  };
}

describe("the assignment model", () => {
  it("creates a valid assignment bound to its strategy and account", async () => {
    const r = applyCommand(
      desk(),
      { type: "upsertAssignment", assignment: assignment() },
      await ctxFor(CONFIG),
    );
    const [stored] = r.data.assignments ?? [];
    expect(stored).toBeDefined();
    expect(stored.strategyId).toBe("str-1");
    expect(stored.accountId).toBe("acc-1");
    expect(stored.configFingerprint).toBe(await fingerprintConfig(CONFIG));
  });

  it("ignores a client-supplied fingerprint and stores the server's", async () => {
    const r = applyCommand(
      desk(),
      {
        type: "upsertAssignment",
        assignment: assignment({ configFingerprint: `${FINGERPRINT_VERSION}:${"f".repeat(64)}` }),
      },
      await ctxFor(CONFIG),
    );
    expect(r.data.assignments?.[0].configFingerprint).toBe(await fingerprintConfig(CONFIG));
  });

  it("refuses the write when the server computed no fingerprint", () => {
    const before = desk();
    const r = applyCommand(
      before,
      { type: "upsertAssignment", assignment: assignment() },
      { operatorId: TEST_OPERATOR, now: NOW },
    );
    // Fail closed: nothing stored rather than stored unverifiable.
    expect(r.data.assignments ?? []).toHaveLength(0);
  });

  it("rejects an unknown strategy or account reference", async () => {
    const ctx = await ctxFor(CONFIG);
    const noStrategy = applyCommand(
      desk(),
      { type: "upsertAssignment", assignment: assignment({ strategyId: "nope" }) },
      ctx,
    );
    expect(noStrategy.data.assignments ?? []).toHaveLength(0);

    const noAccount = applyCommand(
      desk(),
      { type: "upsertAssignment", assignment: assignment({ accountId: "nope" }) },
      ctx,
    );
    expect(noAccount.data.assignments ?? []).toHaveLength(0);
  });

  it("gives two assignments independent configuration objects", async () => {
    let data = desk();
    data = applyCommand(
      data,
      { type: "upsertAssignment", assignment: assignment() },
      await ctxFor(CONFIG),
    ).data;
    data = applyCommand(
      data,
      {
        type: "upsertAssignment",
        assignment: assignment({ id: "asg-2", accountId: "acc-2" }),
      },
      await ctxFor(CONFIG),
    ).data;

    const [a, b] = data.assignments!;
    expect(a.config).not.toBe(b.config);
    expect(a.config.symbols).not.toBe(b.config.symbols);
    expect(a.config.sessions).not.toBe(b.config.sessions);
    expect(a.config.customWindow).not.toBe(b.config.customWindow);
  });

  it("does not let editing one assignment mutate another", async () => {
    let data = desk();
    data = applyCommand(
      data,
      { type: "upsertAssignment", assignment: assignment() },
      await ctxFor(CONFIG),
    ).data;
    data = applyCommand(
      data,
      { type: "upsertAssignment", assignment: assignment({ id: "asg-2", accountId: "acc-2" }) },
      await ctxFor(CONFIG),
    ).data;

    const edited = { ...CONFIG, symbols: ["GBPUSD"], entrySensitivity: 9 };
    data = applyCommand(
      data,
      {
        type: "upsertAssignment",
        assignment: assignment({ id: "asg-2", accountId: "acc-2", config: edited }),
      },
      await ctxFor(edited),
    ).data;

    const first = data.assignments!.find((x) => x.id === "asg-1")!;
    const second = data.assignments!.find((x) => x.id === "asg-2")!;
    expect(first.config.symbols).toEqual(["XAUUSD", "EURUSD"]);
    expect(first.config.entrySensitivity).toBe(5);
    expect(second.config.symbols).toEqual(["GBPUSD"]);
  });

  it("does not share an array with the parent strategy", () => {
    const config = configFromStrategy(STRATEGY);
    expect(config.symbols).not.toBe(STRATEGY.symbols);
    expect(config.sessions).not.toBe(STRATEGY.sessions);
    expect(config.customWindow).not.toBe(STRATEGY.customWindow);
  });

  it("does not treat a disabled assignment as enabled", async () => {
    const a = assignment({ enabled: false });
    expect(assignmentUsable(a)).toBe(false);
    expect(derivedAccountIds(STRATEGY, [a])).toEqual([]);
  });

  it("flags a malformed config rather than storing it unmarked", async () => {
    // The fingerprint is computed from a valid config, the stored config is
    // not: the reducer still canonicalises and raises a block.
    const r = applyCommand(
      desk(),
      {
        type: "upsertAssignment",
        assignment: assignment({
          config: { ...CONFIG, entrySensitivity: 99 } as StrategyAssignmentConfig,
        }),
      },
      await ctxFor(CONFIG),
    );
    expect(r.data.assignments![0].compliance.blocks).toContain("config-malformed");
    expect(assignmentUsable(r.data.assignments![0])).toBe(false);
  });
});

/* ========================================================== compatibility */

describe("accountIds compatibility", () => {
  const legacy: StrategyProfile = { ...STRATEGY, accountIds: ["acc-1", "acc-2"] };

  it("leaves a legacy strategy with no assignments exactly as it was", () => {
    expect(derivedAccountIds(legacy, [])).toEqual(["acc-1", "acc-2"]);
    expect(withDerivedAccountIds([legacy], [])[0]).toBe(legacy);
  });

  it("does not promote legacy accounts into configured assignments", () => {
    const views = legacyAssignments(legacy, []);
    expect(views).toHaveLength(2);
    // No id, no config, no fingerprint — because there are none.
    expect(views[0]).toEqual({ kind: "legacy", strategyId: "str-1", accountId: "acc-1" });
    expect(Object.keys(views[0])).not.toContain("configFingerprint");
  });

  it("derives accountIds from enabled assignments", () => {
    const a = assignment({ id: "asg-1", accountId: "acc-1" });
    const b = assignment({ id: "asg-2", accountId: "acc-2" });
    expect(derivedAccountIds({ ...STRATEGY, accountIds: [] }, [a, b]).sort()).toEqual([
      "acc-1",
      "acc-2",
    ]);
  });

  it("drops a disabled assignment from the derived view", () => {
    const a = assignment({ id: "asg-1", accountId: "acc-1" });
    const b = assignment({ id: "asg-2", accountId: "acc-2", enabled: false });
    expect(derivedAccountIds({ ...STRATEGY, accountIds: [] }, [a, b])).toEqual(["acc-1"]);
  });

  it("does not lose an un-converted legacy account when one is converted", () => {
    // acc-1 configured, acc-2 still legacy. Both must remain assigned.
    const a = assignment({ id: "asg-1", accountId: "acc-1" });
    expect(derivedAccountIds(legacy, [a]).sort()).toEqual(["acc-1", "acc-2"]);
  });

  it("updates the derived view when an assignment is removed", async () => {
    let data = desk({ strategies: [{ ...STRATEGY, accountIds: [] }] });
    data = applyCommand(
      data,
      { type: "upsertAssignment", assignment: assignment() },
      await ctxFor(CONFIG),
    ).data;
    expect(data.strategies[0].accountIds).toEqual(["acc-1"]);

    data = applyCommand(data, { type: "removeAssignment", id: "asg-1" }, {
      operatorId: TEST_OPERATOR,
      now: NOW,
    }).data;
    expect(data.strategies[0].accountIds).toEqual([]);
  });

  it("updates the derived view when an assignment is disabled", async () => {
    let data = desk({ strategies: [{ ...STRATEGY, accountIds: [] }] });
    data = applyCommand(
      data,
      { type: "upsertAssignment", assignment: assignment() },
      await ctxFor(CONFIG),
    ).data;
    data = applyCommand(
      data,
      { type: "setAssignmentEnabled", id: "asg-1", enabled: false },
      { operatorId: TEST_OPERATOR, now: NOW },
    ).data;
    expect(data.strategies[0].accountIds).toEqual([]);
  });
});

/* ====================================================== provider duplicates */

const FUNDEDNEXT = SEED_PROVIDERS.find((p) => p.id === "fundednext")!;
const XM = SEED_PROVIDERS.find((p) => p.id === "xm")!;

describe("same-provider duplicate configurations", () => {
  const fnAccount = (id: string): BrokerAccount => ({
    ...BASE_ACCOUNT,
    id,
    accountId: id,
    providerId: "fundednext",
  });

  it("reads the requirement from provider policy, not a hardcoded id", () => {
    expect(requiresDistinctConfigs("fundednext", SEED_PROVIDERS)).toBe(true);
    expect(requiresDistinctConfigs(null, SEED_PROVIDERS)).toBe(false);
    expect(requiresDistinctConfigs("not-a-provider", SEED_PROVIDERS)).toBe(false);
  });

  it("detects two identical fingerprints on one provider", async () => {
    const fp = (await fingerprintConfig(CONFIG))!;
    const groups = duplicateFingerprints(
      [
        assignment({ id: "a", accountId: "fn-1", configFingerprint: fp }),
        assignment({ id: "b", accountId: "fn-2", configFingerprint: fp }),
      ],
      [fnAccount("fn-1"), fnAccount("fn-2")],
      SEED_PROVIDERS,
    );
    expect(groups).toHaveLength(1);
    expect(groups[0].assignmentIds).toEqual(["a", "b"]);
    expect(groups[0].providerId).toBe("fundednext");
  });

  it("does not flag different fingerprints", async () => {
    const one = (await fingerprintConfig(CONFIG))!;
    const two = (await fingerprintConfig({ ...CONFIG, entrySensitivity: 7 }))!;
    expect(
      duplicateFingerprints(
        [
          assignment({ id: "a", accountId: "fn-1", configFingerprint: one }),
          assignment({ id: "b", accountId: "fn-2", configFingerprint: two }),
        ],
        [fnAccount("fn-1"), fnAccount("fn-2")],
        SEED_PROVIDERS,
      ),
    ).toEqual([]);
  });

  it("does not treat two different providers as a duplicate", async () => {
    const fp = (await fingerprintConfig(CONFIG))!;
    const xmAccount: BrokerAccount = { ...BASE_ACCOUNT, id: "xm-1", providerId: "xm" };
    expect(
      duplicateFingerprints(
        [
          assignment({ id: "a", accountId: "fn-1", configFingerprint: fp }),
          assignment({ id: "b", accountId: "xm-1", configFingerprint: fp }),
        ],
        [fnAccount("fn-1"), xmAccount],
        SEED_PROVIDERS,
      ),
    ).toEqual([]);
  });

  it("ignores a disabled assignment when looking for duplicates", async () => {
    const fp = (await fingerprintConfig(CONFIG))!;
    expect(
      duplicateFingerprints(
        [
          assignment({ id: "a", accountId: "fn-1", configFingerprint: fp }),
          assignment({ id: "b", accountId: "fn-2", configFingerprint: fp, enabled: false }),
        ],
        [fnAccount("fn-1"), fnAccount("fn-2")],
        SEED_PROVIDERS,
      ),
    ).toEqual([]);
  });

  it("blocks duplicates, and clears the block when a config changes", async () => {
    const fp = (await fingerprintConfig(CONFIG))!;
    const accounts = [fnAccount("fn-1"), fnAccount("fn-2")];
    const pair = [
      assignment({ id: "a", accountId: "fn-1", configFingerprint: fp }),
      assignment({ id: "b", accountId: "fn-2", configFingerprint: fp }),
    ];

    const blocked = applyDuplicateBlocks(pair, accounts, SEED_PROVIDERS, NOW);
    expect(blocked.every((x) => x.compliance.blocks.includes("duplicate-config"))).toBe(true);
    // Blocked means not usable, so it drops out of the derived view.
    expect(blocked.filter(assignmentUsable)).toHaveLength(0);

    const differing = (await fingerprintConfig({ ...CONFIG, entrySensitivity: 8 }))!;
    const cleared = applyDuplicateBlocks(
      [blocked[0], { ...blocked[1], configFingerprint: differing }],
      accounts,
      SEED_PROVIDERS,
      NOW,
    );
    expect(cleared.some((x) => x.compliance.blocks.includes("duplicate-config"))).toBe(false);
  });

  it("does not clear a block it did not raise", async () => {
    const malformed = assignment({
      id: "a",
      accountId: "fn-1",
      compliance: { blocks: ["config-malformed"], evaluatedAt: AT },
    });
    const after = applyDuplicateBlocks([malformed], [fnAccount("fn-1")], SEED_PROVIDERS, NOW);
    expect(after[0].compliance.blocks).toContain("config-malformed");
  });

  it("keeps FundedNext restrictive and XM manual-only", () => {
    // A3 must not have loosened either. Both are read straight from policy.
    expect(
      (FUNDEDNEXT.restrictions ?? []).some(
        (r) => r.key === "account-eligibility-review" && r.appliesWhileUnverified,
      ),
    ).toBe(true);
    expect(Object.values(XM.platforms).every((p) => p.automation !== "automation-capable")).toBe(
      true,
    );
  });

  it("cannot widen a permission: blocks only ever subtract", async () => {
    const fp = (await fingerprintConfig(CONFIG))!;
    const accounts = [fnAccount("fn-1"), fnAccount("fn-2")];
    const pair = [
      assignment({ id: "a", accountId: "fn-1", configFingerprint: fp }),
      assignment({ id: "b", accountId: "fn-2", configFingerprint: fp }),
    ];
    const before = derivedAccountIds({ ...STRATEGY, accountIds: [] }, pair);
    const after = derivedAccountIds(
      { ...STRATEGY, accountIds: [] },
      applyDuplicateBlocks(pair, accounts, SEED_PROVIDERS, NOW),
    );
    // Strictly fewer accounts, never more.
    expect(after.length).toBeLessThanOrEqual(before.length);
    expect(after.every((id) => before.includes(id))).toBe(true);
  });
});

/* ============================ duplicate blocks survive account changes */

describe("duplicate detection does not go stale", () => {
  const fn = (id: string): BrokerAccount => ({
    ...BASE_ACCOUNT,
    id,
    accountId: id,
    providerId: "fundednext",
  });
  const xm = (id: string): BrokerAccount => ({
    ...BASE_ACCOUNT,
    id,
    accountId: id,
    providerId: "xm",
  });

  /** Two identical assignments, on accounts at two different providers. */
  async function twoProviders(): Promise<DeskData> {
    let data = desk({
      accounts: [fn("acc-1"), xm("acc-2")],
      providers: SEED_PROVIDERS,
      strategies: [{ ...STRATEGY, accountIds: [] }],
    });
    const ctx = await ctxFor(CONFIG);
    data = applyCommand(
      data,
      { type: "upsertAssignment", assignment: assignment({ id: "asg-1", accountId: "acc-1" }) },
      ctx,
    ).data;
    data = applyCommand(
      data,
      { type: "upsertAssignment", assignment: assignment({ id: "asg-2", accountId: "acc-2" }) },
      ctx,
    ).data;
    // Different providers, so no duplicate yet. That part is already correct.
    expect(data.assignments!.every((a) => a.compliance.blocks.length === 0)).toBe(true);
    return data;
  }

  it("re-evaluates when an account moves to another provider", async () => {
    // Moving acc-2 to FundedNext makes the pair a same-provider duplicate.
    // If the blocks are only recomputed on assignment commands, this slips
    // through and both accounts stay in the derived view.
    const data = applyCommand(
      await twoProviders(),
      { type: "upsertAccount", account: fn("acc-2") },
      { operatorId: TEST_OPERATOR, now: NOW },
    ).data;

    expect(
      data.assignments!.every((a) => a.compliance.blocks.includes("duplicate-config")),
    ).toBe(true);
    expect(data.strategies[0].accountIds).toEqual([]);
  });

  it("clears the block when an account moves away again", async () => {
    let data = applyCommand(
      await twoProviders(),
      { type: "upsertAccount", account: fn("acc-2") },
      { operatorId: TEST_OPERATOR, now: NOW },
    ).data;
    data = applyCommand(
      data,
      { type: "upsertAccount", account: xm("acc-2") },
      { operatorId: TEST_OPERATOR, now: NOW },
    ).data;
    expect(
      data.assignments!.some((a) => a.compliance.blocks.includes("duplicate-config")),
    ).toBe(false);
  });

  it("drops assignments for an account that no longer exists", async () => {
    const data = applyCommand(
      await twoProviders(),
      { type: "removeAccount", id: "acc-2" },
      { operatorId: TEST_OPERATOR, now: NOW },
    ).data;
    // A dangling assignment is not a configuration, it is a stale pointer.
    expect(data.assignments!.map((a) => a.accountId)).toEqual(["acc-1"]);
    expect(data.strategies[0].accountIds).toEqual(["acc-1"]);
  });
});

/* ============================================= the A3/A2 boundary holds */

describe("A3 does not widen what A2 refuses", () => {
  it("an assignment does not make an ineligible account eligible", async () => {
    // An account with no eligibility record, fully assigned and fingerprinted.
    const { automationEligibility: _drop, ...ineligible } = ACC1;
    const { generateSignals } = await import("../sim/signals");

    let data = desk({
      accounts: [ineligible as BrokerAccount, ACC2],
      strategies: [{ ...STRATEGY, accountIds: [] }],
    });
    data = applyCommand(
      data,
      { type: "upsertAssignment", assignment: assignment() },
      await ctxFor(CONFIG),
    ).data;
    // The assignment exists and the derived view includes the account...
    expect(data.strategies[0].accountIds).toEqual(["acc-1"]);

    // ...and admission still refuses it, because eligibility is a separate gate.
    const r = generateSignals({
      accounts: data.accounts,
      strategies: data.strategies,
      positions: [],
      closedTrades: [],
      defaults: data.defaults,
      overrides: {},
      prices: { XAUUSD: 3750 },
      spreads: { XAUUSD: 20 },
      activeStrategyId: STRATEGY.id,
      selectedAccountId: "acc-1",
      now: NOW,
      providers: data.providers,
      operatorId: TEST_OPERATOR,
      feed: "simulated",
      candles: {},
      parameters: null,
    });
    expect(r.opened).toHaveLength(0);
    // By that gate, and not for want of candles.
    expect(r.decisions.map((d) => d.reason)).toEqual(["automation-not-permitted"]);
  });

  it("an assignment to one account cannot authorise another", async () => {
    let data = desk({ strategies: [{ ...STRATEGY, accountIds: [] }] });
    data = applyCommand(
      data,
      { type: "upsertAssignment", assignment: assignment({ accountId: "acc-1" }) },
      await ctxFor(CONFIG),
    ).data;
    expect(data.strategies[0].accountIds).toEqual(["acc-1"]);
    expect(data.strategies[0].accountIds).not.toContain("acc-2");
  });

  it("leaves providers, risk defaults and account records untouched", async () => {
    const before = desk({ strategies: [{ ...STRATEGY, accountIds: [] }] });
    const after = applyCommand(
      before,
      { type: "upsertAssignment", assignment: assignment() },
      await ctxFor(CONFIG),
    ).data;
    expect(after.providers).toBe(before.providers);
    expect(after.defaults).toBe(before.defaults);
    expect(after.accounts).toBe(before.accounts);
    expect(after.positions).toBe(before.positions);
  });
});
