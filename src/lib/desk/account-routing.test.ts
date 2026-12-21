/**
 * Master 04F — Phase A4: resolving what each account trades.
 *
 * A3 made assignments the operator's record of which account runs which
 * strategy with which configuration. A4 makes that record the *routing
 * authority*, replacing the single selected account the loop used before.
 * These tests hold the resolution to the rules in §4: the destination comes
 * from stored assignment data, each account's configuration is its own, and
 * nothing a proposal carries can widen the set.
 */

import { describe, expect, it } from "vitest";
import { effectiveStrategy, primaryRoute, routesFor } from "./account-routing";
import { migrate, SCHEMA_VERSION } from "./migrate";
import { setAllLoops } from "./loops";
import {
  A4_AT,
  A4_NOW,
  CONFIG,
  accountFixture,
  assignmentFixture,
  strategyFixture,
  v1Populated,
} from "./a4-fixtures";
import { cloneConfig } from "../strategy/assignment";
import type { DeskData } from "./types";

const desk = (over: Partial<DeskData> = {}): DeskData => {
  const r = migrate(v1Populated(over), 1, SCHEMA_VERSION);
  if (!r.ok) throw new Error(`fixture would not migrate: ${r.detail}`);
  return setAllLoops(r.data, "Running", A4_NOW);
};

/** Both accounts assigned to the one strategy, each with its own config. */
const assigned = (over: Partial<DeskData> = {}): DeskData =>
  desk({
    strategies: [strategyFixture({ accountIds: [] })],
    assignments: [
      assignmentFixture({
        id: "asg-1",
        accountId: "acc-1",
        config: cloneConfig({ ...CONFIG, spreadLimitPoints: 11, cooldownSeconds: 30 }),
      }),
      assignmentFixture({
        id: "asg-2",
        accountId: "acc-2",
        config: cloneConfig({ ...CONFIG, spreadLimitPoints: 99, cooldownSeconds: 0 }),
      }),
    ],
    ...over,
  });

/* ====================================================== what each account gets */

describe("each account resolves its own route", () => {
  it("routes an assigned account through its own assignment", () => {
    const d = assigned();
    const route = primaryRoute(d, "acc-1")!;
    expect(route.source).toBe("assignment");
    expect(route.assignment?.id).toBe("asg-1");
    expect(route.config?.spreadLimitPoints).toBe(11);
  });

  it("two accounts on one strategy keep entirely separate configurations", () => {
    /**
     * The point of A3's per-account configuration, now that A4 actually
     * runs it. If these two ever shared a resolved configuration, a change
     * to one funded account's spread cap would silently change another's.
     */
    const d = assigned();
    const one = effectiveStrategy(primaryRoute(d, "acc-1")!);
    const two = effectiveStrategy(primaryRoute(d, "acc-2")!);

    expect(one.spreadLimitPoints).toBe(11);
    expect(two.spreadLimitPoints).toBe(99);
    expect(one.cooldownSeconds).toBe(30);
    expect(two.cooldownSeconds).toBe(0);
  });

  it("narrows the strategy to the one account it resolved for", () => {
    /**
     * The admission gate's eligibility predicate is
     * `strategy.accountIds.includes(a.id)`. Handing it a list of exactly
     * one makes a cross-account fallback structurally impossible rather
     * than merely disallowed — there is no second account for it to reach.
     */
    const d = assigned();
    expect(effectiveStrategy(primaryRoute(d, "acc-1")!).accountIds).toEqual(["acc-1"]);
    expect(effectiveStrategy(primaryRoute(d, "acc-2")!).accountIds).toEqual(["acc-2"]);
  });

  it("gives an account with no assignment and no legacy membership no route", () => {
    const d = desk({ strategies: [strategyFixture({ accountIds: ["acc-1"] })], assignments: [] });
    expect(routesFor(d, "acc-2")).toEqual([]);
    expect(primaryRoute(d, "acc-2")).toBeNull();
  });

  it("gives an unknown account no route", () => {
    expect(routesFor(assigned(), "acc-nobody")).toEqual([]);
  });

  it("orders routes by the desk's own strategy list, deterministically", () => {
    const d = desk({
      strategies: [
        strategyFixture({ id: "str-1", accountIds: ["acc-1"] }),
        strategyFixture({ id: "str-2", accountIds: ["acc-1"] }),
      ],
      assignments: [],
    });
    for (let i = 0; i < 3; i += 1) {
      expect(routesFor(d, "acc-1").map((r) => r.strategy.id)).toEqual(["str-1", "str-2"]);
    }
  });
});

/* =============================================== assignments that must not run */

describe("an assignment that is not usable is not a route", () => {
  it("a disabled assignment yields no route", () => {
    const base = assigned();
    const d = {
      ...base,
      assignments: base.assignments!.map((a) =>
        a.id === "asg-1" ? { ...a, enabled: false } : a,
      ),
    };
    expect(routesFor(d, "acc-1")).toEqual([]);
    expect(routesFor(d, "acc-2")).toHaveLength(1);
  });

  it("a compliance-blocked assignment yields no route", () => {
    for (const block of [
      "duplicate-config",
      "fingerprint-mismatch",
      "config-malformed",
      "fingerprint-version",
    ] as const) {
      const base = assigned();
      const d = {
        ...base,
        assignments: base.assignments!.map((a) =>
          a.id === "asg-1" ? { ...a, compliance: { blocks: [block], evaluatedAt: A4_AT } } : a,
        ),
      };
      expect(routesFor(d, "acc-1")).toEqual([]);
    }
  });

  it("a blocked assignment does not fall back to the legacy path", () => {
    /**
     * A4 §4, on the legacy compatibility path: it must never *"allow a
     * disabled or blocked assignment to become executable."*
     *
     * The shape that would do it: the account is both named in the
     * strategy's legacy `accountIds` and holds an assignment for that same
     * strategy. If the resolver treated a blocked assignment as "no
     * assignment" and then consulted `accountIds`, the block would be
     * worth nothing. So a real assignment record decides the question
     * outright — usable or no route — and the legacy list is consulted only
     * when there is no record at all.
     */
    const base = assigned();
    const d = {
      ...base,
      // The legacy list names the very account whose assignment is blocked.
      strategies: [strategyFixture({ id: "str-1", accountIds: ["acc-1", "acc-2"] })],
      assignments: base.assignments!.map((a) =>
        a.id === "asg-1"
          ? { ...a, compliance: { blocks: ["duplicate-config" as const], evaluatedAt: A4_AT } }
          : a,
      ),
    };
    expect(routesFor(d, "acc-1")).toEqual([]);
  });

  it("another account's assignment is not a route for this one", () => {
    const d = desk({
      strategies: [strategyFixture({ accountIds: [] })],
      assignments: [assignmentFixture({ id: "asg-1", accountId: "acc-2" })],
    });
    expect(routesFor(d, "acc-1")).toEqual([]);
    expect(routesFor(d, "acc-2")).toHaveLength(1);
  });
});

/* ====================================================== the legacy path */

describe("accounts from before assignments existed", () => {
  const legacy = (): DeskData =>
    desk({ strategies: [strategyFixture({ accountIds: ["acc-1"] })], assignments: [] });

  it("still routes through the strategy's own account list", () => {
    const route = primaryRoute(legacy(), "acc-1")!;
    expect(route.source).toBe("legacy");
    expect(route.assignment).toBeNull();
  });

  it("carries no configuration of its own, rather than an invented one", () => {
    /**
     * Master 04E §3.4 forbids inventing configurations for legacy records.
     * Deriving one from the parent strategy would be exactly that — and it
     * would then look, to everything downstream, like an operator had
     * entered it.
     */
    expect(primaryRoute(legacy(), "acc-1")!.config).toBeNull();
  });

  it("runs the parent strategy unchanged but for the narrowed account list", () => {
    const d = legacy();
    const strategy = d.strategies[0];
    const effective = effectiveStrategy(primaryRoute(d, "acc-1")!);
    expect(effective).toEqual({ ...strategy, accountIds: ["acc-1"] });
  });

  it("does not route an account the legacy list does not name", () => {
    expect(routesFor(legacy(), "acc-2")).toEqual([]);
  });

  it("a real assignment takes precedence over the legacy list", () => {
    const d = desk({
      strategies: [strategyFixture({ accountIds: ["acc-1"] })],
      assignments: [
        assignmentFixture({
          id: "asg-1",
          accountId: "acc-1",
          config: cloneConfig({ ...CONFIG, spreadLimitPoints: 7 }),
        }),
      ],
    });
    const route = primaryRoute(d, "acc-1")!;
    expect(route.source).toBe("assignment");
    expect(effectiveStrategy(route).spreadLimitPoints).toBe(7);
  });
});

/* ============================================= the engine cannot widen this */

describe("the destination set comes from stored data alone", () => {
  it("is unchanged by the desk's UI selections", () => {
    const base = assigned();
    const ids = (d: DeskData) =>
      d.accounts.map((a) => a.id).filter((id) => primaryRoute(d, id) !== null);

    const baseline = ids(base);
    for (const selected of ["acc-1", "acc-2", "", "acc-ghost"]) {
      expect(ids({ ...base, selectedAccountId: selected, activeStrategyId: "" })).toEqual(baseline);
    }
  });

  it("is unchanged by an account being added that is assigned to nothing", () => {
    const base = assigned();
    const grown = {
      ...base,
      accounts: [...base.accounts, accountFixture("acc-9")],
    };
    expect(primaryRoute(grown, "acc-9")).toBeNull();
  });

  it("resolves from assignments even when the strategy's legacy list is empty", () => {
    const d = assigned();
    expect(d.strategies[0].accountIds).toEqual([]);
    expect(primaryRoute(d, "acc-1")).not.toBeNull();
    expect(primaryRoute(d, "acc-2")).not.toBeNull();
  });
});
