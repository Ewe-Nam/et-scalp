/**
 * Master 04F — Phase A4: the pure schema migration.
 *
 * Everything under test here has no storage, no clock and no Durable Object
 * behind it, which is the whole reason A4 §7 requires `migrate` to be pure:
 * a migration that can be replayed against a captured blob is a migration
 * whose data loss can be proven absent rather than asserted.
 *
 * The storage half — backup, verification, atomicity, retention, rollback —
 * is `schema.test.ts`.
 */

import { describe, expect, it } from "vitest";
import {
  countsMatch,
  countsOf,
  inheritingAccount,
  looksLikeDesk,
  migrate,
  SCHEMA_VERSION,
  validateV2,
  versionOf,
} from "./migrate";
import { seedDeskData } from "./reduce";
import { accountLoops, loopFor, orphanLoopKeys } from "./loops";
import {
  A4_AT,
  A4_NOW,
  accountFixture,
  assignmentFixture,
  strategyFixture,
  v1Desk,
  v1Populated,
} from "./a4-fixtures";
import type { ClosedTrade, RiskOverrideMap, SimulatedPosition } from "../types";
import type { DeskData } from "./types";

const migrated = (data: DeskData): DeskData => {
  const r = migrate(data, versionOf(data), SCHEMA_VERSION);
  if (!r.ok) throw new Error(`expected a migration, got ${r.reason}: ${r.detail}`);
  return r.data;
};

/* ======================================================= version handling */

describe("schema versions", () => {
  it("reads an absent version as 1", () => {
    expect(versionOf(v1Desk())).toBe(1);
  });

  it("reads the stored version when there is one", () => {
    expect(versionOf({ ...v1Desk(), schemaVersion: 2 })).toBe(2);
  });

  it("does not infer a version from the presence of A4 fields", () => {
    /**
     * A4 §7: *"do not infer a version from the presence of arbitrary
     * fields."* A blob holding `accountLoops` but no version is what a
     * half-finished write looks like, and it must still be recognised as v1
     * and migrated properly rather than mistaken for a finished migration.
     */
    const halfWritten = { ...v1Populated(), accountLoops: {} } as DeskData;
    expect(versionOf(halfWritten)).toBe(1);
    expect(migrated(halfWritten).schemaVersion).toBe(2);
  });

  it("treats a nonsensical version as 1 rather than trusting it", () => {
    for (const bad of [0, -3, 1.5, Number.NaN, "2" as unknown as number]) {
      expect(versionOf({ ...v1Desk(), schemaVersion: bad })).toBe(1);
    }
  });

  it("a freshly seeded desk is born at the current version", () => {
    const seeded = seedDeskData();
    expect(versionOf(seeded)).toBe(SCHEMA_VERSION);
    expect(seeded.accountLoops).toBeDefined();
  });
});

/* ============================================================ the contract */

describe("migrate is a total, honest function", () => {
  it("is a no-op when from equals to", () => {
    const data = v1Populated();
    const r = migrate(data, 1, 1);
    expect(r.ok).toBe(true);
    if (r.ok) expect(r.data).toBe(data);
  });

  it("is idempotent: running it twice changes nothing the second time", () => {
    const once = migrated(v1Populated());
    const twice = migrate(once, versionOf(once), SCHEMA_VERSION);
    expect(twice.ok).toBe(true);
    if (twice.ok) expect(twice.data).toBe(once);
    expect(JSON.stringify(once)).toBe(JSON.stringify(migrated(v1Populated())));
  });

  it("is deterministic: the same blob migrates to the same bytes", () => {
    expect(JSON.stringify(migrated(v1Populated()))).toBe(
      JSON.stringify(migrated(v1Populated())),
    );
  });

  it("refuses a downgrade rather than attempting one", () => {
    const r = migrate(migrated(v1Populated()), 2, 1);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.reason).toBe("downgrade-unsupported");
  });

  it("refuses a path it does not know", () => {
    const r = migrate(v1Populated(), 1, 9);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.reason).toBe("unsupported-path");
  });

  it("refuses a blob that is not shaped like a desk", () => {
    for (const junk of [null, undefined, 42, "desk", {}, { accounts: "no" }]) {
      expect(looksLikeDesk(junk)).toBe(false);
      const r = migrate(junk as unknown as DeskData, 1, 2);
      expect(r.ok).toBe(false);
      if (!r.ok) expect(r.reason).toBe("malformed-state");
    }
  });
});

/* ======================================================= no data is lost */

describe("preservation", () => {
  const position: SimulatedPosition = {
    ...(seedDeskData().positions[0] ?? ({} as SimulatedPosition)),
    id: "pos-1",
    ticket: "T-1",
    accountId: "acc-1",
    strategyId: "str-1",
    symbol: "XAUUSD",
    direction: "long",
    lots: 0.1,
    entryPrice: 3750,
    currentPrice: 3750,
    stopLoss: 3740,
    takeProfits: [],
    openedAt: A4_AT,
    status: "Open",
    pnl: 0,
    pnlPips: 0,
    swap: 0,
    commission: 0,
  } as SimulatedPosition;

  const closed: ClosedTrade = {
    ...(seedDeskData().closedTrades[0] ?? ({} as ClosedTrade)),
    id: "ct-1",
    accountId: "acc-1",
    strategyId: "str-1",
    symbol: "XAUUSD",
    direction: "long",
    lots: 0.1,
    entryPrice: 3700,
    exitPrice: 3750,
    pnl: 50,
    openedAt: A4_AT,
    closedAt: A4_AT,
  } as ClosedTrade;

  const overrides: RiskOverrideMap = {
    global: { maxOpenPositions: 3 },
    "account:acc-1": { maxOpenPositions: 2 },
    "strategy:str-1": { cooldownSeconds: 30 },
    "symbol:XAUUSD": { spreadLimitPoints: 15 },
    "provider:prov-a": { maxOpenPositions: 1 },
  } as RiskOverrideMap;

  const rich = () =>
    v1Populated({
      positions: [position, { ...position, id: "pos-2", status: "Pending" }],
      closedTrades: [closed],
      overrides,
      assignments: [assignmentFixture()],
      loggedBreaches: ["acc-1:maxDailyLoss"],
      engine: { ...seedDeskData().engine!, bound: true },
    });

  it("every count survives", () => {
    const before = countsOf(rich());
    const after = countsOf(migrated(rich()));
    expect(countsMatch(before, after)).toBeNull();
  });

  it("open and pending positions survive byte for byte", () => {
    const after = migrated(rich());
    expect(after.positions).toEqual(rich().positions);
    expect(after.positions.map((p) => p.status)).toEqual(["Open", "Pending"]);
  });

  it("closed-trade history survives", () => {
    expect(migrated(rich()).closedTrades).toEqual(rich().closedTrades);
  });

  it("risk defaults and every override scope survive", () => {
    const after = migrated(rich());
    expect(after.defaults).toEqual(rich().defaults);
    expect(after.overrides).toEqual(overrides);
    expect(Object.keys(after.overrides).sort()).toEqual(Object.keys(overrides).sort());
  });

  it("accounts keep their provider and eligibility information", () => {
    const after = migrated(rich());
    expect(after.accounts).toEqual(rich().accounts);
    expect(after.accounts[0].automationEligibility).toEqual(
      rich().accounts[0].automationEligibility,
    );
  });

  it("A3 assignments keep their configuration, fingerprint and blocks", () => {
    const blocked = assignmentFixture({ compliance: { blocks: ["duplicate-config"], evaluatedAt: A4_AT } });
    const after = migrated(v1Populated({ assignments: [blocked] }));
    expect(after.assignments).toEqual([blocked]);
    expect(after.assignments?.[0].configFingerprint).toBe(blocked.configFingerprint);
    expect(after.assignments?.[0].compliance.blocks).toEqual(["duplicate-config"]);
  });

  it("engine binding and engine state survive", () => {
    const after = migrated(rich());
    expect(after.engine).toEqual(rich().engine);
    expect(after.engine?.bound).toBe(true);
  });

  it("feed state, price state, alerts and breach records survive", () => {
    const after = migrated(rich());
    expect(after.feed).toEqual(rich().feed);
    expect(after.simPrices).toEqual(rich().simPrices);
    expect(after.alerts).toEqual(rich().alerts);
    expect(after.loggedBreaches).toEqual(["acc-1:maxDailyLoss"]);
  });

  it("the account and strategy selections survive, as selections", () => {
    const after = migrated(rich());
    expect(after.selectedAccountId).toBe("acc-1");
    expect(after.activeStrategyId).toBe("str-1");
  });

  it("does not drop a field it has never heard of", () => {
    /**
     * A4 §7: *"do not silently drop unknown or unrecognised state
     * fields."* The way not to drop a field you do not know about is not to
     * enumerate the ones you do, and this is the test that holds the
     * migration to building its result by spreading rather than by listing.
     */
    const withExtra = { ...v1Populated(), somethingFromTheFuture: { a: 1 } } as DeskData & {
      somethingFromTheFuture: unknown;
    };
    const after = migrated(withExtra) as typeof withExtra;
    expect(after.somethingFromTheFuture).toEqual({ a: 1 });
  });

  it("adds exactly two fields and changes nothing else", () => {
    const before = v1Populated();
    const after = migrated(before);
    const added = Object.keys(after).filter((k) => !(k in before));
    expect(added.sort()).toEqual(["accountLoops", "schemaVersion"]);
    for (const key of Object.keys(before) as (keyof DeskData)[]) {
      expect(after[key]).toEqual(before[key]);
    }
  });
});

/* ================================================ conservative loop set-up */

describe("initial account-loop mapping", () => {
  it("gives every account a loop, keyed by its own id", () => {
    const after = migrated(v1Populated());
    expect(Object.keys(after.accountLoops ?? {}).sort()).toEqual(["acc-1", "acc-2"]);
    for (const id of ["acc-1", "acc-2"]) expect(loopFor(after, id)?.accountId).toBe(id);
    expect(orphanLoopKeys(after)).toEqual([]);
  });

  it("does not start every account because the old desk said Running", () => {
    /**
     * A4 §7, in one line: *"migration must not start every account merely
     * because the old desk-wide botState was Running."* The old loop ran one
     * account; starting four would quadruple a desk's exposure on deploy.
     */
    const after = migrated(v1Populated({ botState: "Running", selectedAccountId: "acc-1" }));
    expect(loopFor(after, "acc-1")?.botState).toBe("Running");
    expect(loopFor(after, "acc-2")?.botState).toBe("Paused");
  });

  it("lets the account the old loop actually operated inherit Running", () => {
    const after = migrated(v1Populated({ botState: "Running", selectedAccountId: "acc-2" }));
    expect(loopFor(after, "acc-2")?.botState).toBe("Running");
    expect(loopFor(after, "acc-1")?.botState).toBe("Paused");
  });

  it("pauses everything when the old running state cannot be attributed", () => {
    for (const selected of ["", "acc-gone", "   "]) {
      const after = migrated(v1Populated({ botState: "Running", selectedAccountId: selected }));
      expect(inheritingAccount(v1Populated({ botState: "Running", selectedAccountId: selected })))
        .toBeNull();
      expect(accountLoops(after).map(({ loop }) => loop.botState)).toEqual(["Paused", "Paused"]);
    }
  });

  it("pauses everything on a desk that was not running", () => {
    for (const state of ["Paused", "Stopped", "Error"] as const) {
      const after = migrated(v1Populated({ botState: state, selectedAccountId: "acc-1" }));
      expect(accountLoops(after).every(({ loop }) => loop.botState === "Paused")).toBe(true);
    }
  });

  it("takes assignmentIds only from real assignment records", () => {
    const after = migrated(
      v1Populated({
        assignments: [
          assignmentFixture({ id: "asg-1", accountId: "acc-1" }),
          assignmentFixture({ id: "asg-2", accountId: "acc-1" }),
        ],
      }),
    );
    expect(loopFor(after, "acc-1")?.assignmentIds).toEqual(["asg-1", "asg-2"]);
    // `acc-2` is named by no assignment, so it carries none. Legacy accounts
    // are resolved through the legacy path, never by inventing an id here.
    expect(loopFor(after, "acc-2")?.assignmentIds).toEqual([]);
  });

  it("gives a legacy strategy's accounts empty assignment lists, not invented ones", () => {
    const after = migrated(
      v1Populated({ strategies: [strategyFixture({ accountIds: ["acc-1", "acc-2"] })], assignments: [] }),
    );
    expect(loopFor(after, "acc-1")?.assignmentIds).toEqual([]);
    expect(loopFor(after, "acc-2")?.assignmentIds).toEqual([]);
    expect(after.assignments ?? []).toEqual([]);
  });

  it("carries connection status from the account and no halt at all", () => {
    const after = migrated(
      v1Populated({ accounts: [accountFixture("acc-1", { status: "Disconnected" })] }),
    );
    expect(loopFor(after, "acc-1")?.connection).toBe("Disconnected");
    expect(loopFor(after, "acc-1")?.halt).toBeNull();
  });

  it("takes dailyAnchor from the desk's own epoch, reading no clock", () => {
    const before = v1Populated();
    expect(loopFor(migrated(before), "acc-1")?.dailyAnchor).toBe(before.dataEpoch);
    expect(loopFor(migrated(before), "acc-1")?.lastHeartbeat).toBe(before.lastHeartbeat);
  });

  it("handles an empty desk", () => {
    const after = migrated(v1Desk());
    expect(after.accountLoops).toEqual({});
    expect(validateV2(after)).toBeNull();
  });
});

/* =============================================================== validation */

describe("structural validation of the migrated blob", () => {
  it("accepts a well-formed v2 desk", () => {
    expect(validateV2(migrated(v1Populated()))).toBeNull();
  });

  it("rejects a desk whose version is not 2", () => {
    expect(validateV2(v1Populated())).toMatch(/schemaVersion/);
  });

  it("rejects a missing loop map", () => {
    const broken = { ...migrated(v1Populated()) };
    delete broken.accountLoops;
    expect(validateV2(broken)).toMatch(/accountLoops is missing/);
  });

  it("rejects an account with no loop", () => {
    const after = migrated(v1Populated());
    const loops = { ...after.accountLoops };
    delete loops["acc-2"];
    expect(validateV2({ ...after, accountLoops: loops })).toMatch(/acc-2 has no loop/);
  });

  it("rejects a loop filed under a key it disagrees with", () => {
    const after = migrated(v1Populated());
    const loops = {
      ...after.accountLoops,
      "acc-1": { ...after.accountLoops!["acc-1"], accountId: "acc-2" },
    };
    expect(validateV2({ ...after, accountLoops: loops })).toMatch(/claims accountId/);
  });

  it("rejects a loop key that is not an account", () => {
    const after = migrated(v1Populated());
    const loops = { ...after.accountLoops, ghost: { ...after.accountLoops!["acc-1"], accountId: "ghost" } };
    expect(validateV2({ ...after, accountLoops: loops })).toMatch(/ghost has no account/);
  });

  it("rejects a loop naming an assignment that does not exist", () => {
    const after = migrated(v1Populated());
    const loops = {
      ...after.accountLoops,
      "acc-1": { ...after.accountLoops!["acc-1"], assignmentIds: ["asg-ghost"] },
    };
    expect(validateV2({ ...after, accountLoops: loops })).toMatch(/unknown assignment/);
  });

  it("rejects a loop claiming another account's assignment", () => {
    const after = migrated(v1Populated({ assignments: [assignmentFixture({ accountId: "acc-2" })] }));
    const loops = {
      ...after.accountLoops,
      "acc-1": { ...after.accountLoops!["acc-1"], assignmentIds: ["asg-1"] },
    };
    expect(validateV2({ ...after, accountLoops: loops })).toMatch(/belonging to acc-2/);
  });

  it("rejects an assignment pointing at an account or strategy that is gone", () => {
    const r = migrate(v1Populated({ assignments: [assignmentFixture({ accountId: "nope" })] }), 1, 2);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.detail).toMatch(/unknown account/);

    const s = migrate(v1Populated({ assignments: [assignmentFixture({ strategyId: "nope" })] }), 1, 2);
    expect(s.ok).toBe(false);
    if (!s.ok) expect(s.detail).toMatch(/unknown strategy/);
  });

  it("rejects duplicate account ids", () => {
    const dup = v1Populated({ accounts: [accountFixture("acc-1"), accountFixture("acc-1")] });
    const r = migrate(dup, 1, 2);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.detail).toMatch(/duplicate account id/);
  });
});

/* ============================================================ count helper */

describe("preservation counts", () => {
  it("names the first count that differs", () => {
    const a = countsOf(v1Populated());
    const b = { ...a, positions: a.positions + 1 };
    expect(countsMatch(a, b)).toMatch(/positions/);
  });

  it("says nothing when they match", () => {
    expect(countsMatch(countsOf(v1Populated()), countsOf(v1Populated()))).toBeNull();
  });

  it("counts a desk with missing optional collections as zero, not as a crash", () => {
    const sparse = { ...v1Desk(), assignments: undefined, alerts: [] } as DeskData;
    expect(countsOf(sparse).assignments).toBe(0);
  });
});

/* ------------------------------------------------------------ silence lint */
void A4_NOW;
