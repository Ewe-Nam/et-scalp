/**
 * Which strategy, with which configuration, each account trades.
 * (Master 04F §4, Phase A4.)
 *
 * Before A4 this question had a single answer for the whole desk: the
 * strategy named by `activeStrategyId`, on the account named by
 * `selectedAccountId`. Both are UI selections, and making them the execution
 * routing authority meant that clicking a different account in the header
 * changed what the server traded. A4 §3 ends that: the selections stay, as
 * selections, and routing is resolved from the stored assignment model.
 *
 * Three properties this file is responsible for, each of them a requirement
 * rather than a nicety:
 *
 *  1. **An account can only ever route to itself.** The effective strategy
 *     handed to the admission gate carries `accountIds: [accountId]`, so the
 *     gate's own eligibility predicate cannot find any other account to fall
 *     back to. The no-cross-account-fallback rule stops being a flag that a
 *     caller has to remember to pass and becomes a property of the data.
 *  2. **A blocked assignment cannot be rescued by the legacy path.** If an
 *     account has a real assignment for a strategy and that assignment is
 *     disabled or blocked, the account simply has no route for that strategy.
 *     It does *not* fall through to the legacy `accountIds` list — A4 §4
 *     forbids exactly that, and it is the obvious way to get it wrong.
 *  3. **No assignment is invented.** A legacy route carries
 *     `assignment: null` and says so. Master 04E §3.4 forbids manufacturing
 *     an id, a configuration or a fingerprint for an account the operator
 *     never configured, and a route that pretended otherwise would be doing
 *     precisely that.
 *
 * Nothing here grants permission. A route says *what* an account would trade
 * if it were allowed to; whether it is allowed is still decided downstream by
 * the A2 eligibility gate, provider policy, the risk resolution and the
 * connection check, none of which this file can see or influence.
 */

import type { StrategyProfile } from "../types";
import type { StrategyAssignment, StrategyAssignmentConfig } from "../strategy/assignment";
import { cloneConfig } from "../strategy/assignment";
import { assignmentUsable, legacyAssignments } from "../strategy/assignments-view";
import type { DeskData } from "./types";

/** Where a route's configuration came from. */
export type RouteSource = "assignment" | "legacy";

export interface AccountRoute {
  accountId: string;
  /** The strategy this route trades. */
  strategy: StrategyProfile;
  /** The governing assignment, or null when this is a legacy route. */
  assignment: StrategyAssignment | null;
  source: RouteSource;
  /**
   * The assignment's own independently stored parameters.
   *
   * Null on a legacy route, and deliberately so: a legacy account has no
   * configuration of its own, and deriving one from the parent strategy
   * would be inventing the very thing Master 04E §3.4 forbids inventing.
   * A legacy route trades the parent strategy exactly as stored.
   */
  config: StrategyAssignmentConfig | null;
}

/**
 * Every route this account has, in deterministic order.
 *
 * Ordered by `data.strategies`, which is the desk's own stored order and the
 * one the operator sees. Deterministic iteration is a requirement of A4 §4,
 * and an order derived from stored data rather than from object-key
 * enumeration is the one that survives a reload.
 */
export function routesFor(data: DeskData, accountId: string): AccountRoute[] {
  const assignments = data.assignments ?? [];
  const routes: AccountRoute[] = [];

  for (const strategy of data.strategies) {
    const real = assignments.find(
      (a) => a.strategyId === strategy.id && a.accountId === accountId,
    );

    if (real) {
      // Real assignment present: it decides, and there is no second chance.
      // A disabled or blocked assignment yields no route for this strategy,
      // and must not reach the legacy branch below.
      if (assignmentUsable(real)) {
        routes.push({
          accountId,
          strategy,
          assignment: real,
          source: "assignment",
          config: cloneConfig(real.config),
        });
      }
      continue;
    }

    // No assignment at all for this (strategy, account): the legacy path.
    // Taken from `legacyAssignments`, which is the authoritative answer to
    // "in `accountIds`, with no assignment" rather than a re-derivation of
    // it here that could drift.
    const legacy = legacyAssignments(strategy, assignments);
    if (legacy.some((l) => l.accountId === accountId)) {
      routes.push({
        accountId,
        strategy,
        assignment: null,
        source: "legacy",
        config: null,
      });
    }
  }

  return routes;
}

/**
 * The one route this account trades on a given step.
 *
 * One decision per account per step. Master 04B §3.3 keeps the warning that
 * `admit.ts` has carried since before any of this — *"trading several at
 * once from a single loop is how a desk ends up with correlated risk it
 * never sized for"* — and A4 does not lift it: it generalises *one account
 * per step* to *one decision per account per step*, which is a different
 * thing.
 *
 * First route wins, and "first" is stable because `routesFor` is ordered by
 * the desk's own strategy list. An account assigned to several strategies
 * therefore trades the earliest of them, every step, rather than a different
 * one depending on object-key order.
 */
export function primaryRoute(data: DeskData, accountId: string): AccountRoute | null {
  return routesFor(data, accountId)[0] ?? null;
}

/**
 * The strategy as this route trades it.
 *
 * A `StrategyProfile` whose twelve configurable parameters come from the
 * route's configuration rather than from the shared parent. For an
 * assignment route that is the assignment's own independently stored
 * configuration, which is the entire point of A3; for a legacy route it is
 * the parent's own values, unchanged, which is the entire point of legacy
 * compatibility.
 *
 * `accountIds` is narrowed to this one account. That is what makes
 * cross-account fallback structurally impossible downstream: the admission
 * gate's eligibility predicate is `strategy.accountIds.includes(a.id)`, and
 * a list of one has nothing else in it to find.
 *
 * `id` and `name` are kept, so strategy-scope risk overrides still resolve
 * against the real strategy and operator-facing messages still name it.
 *
 * **On the six unsimulated fields.** `sessions`, `timeframe`, `customWindow`,
 * `trendFilter`, `volatilityFilter` and `newsBlackout` are carried here
 * exactly as stored. They are carried, not interpreted: the simulator does
 * not read them today and A4 §10 forbids inventing semantics for them. What
 * this function demonstrates is that the account-loop architecture *can*
 * carry assignment-specific configuration into the simulator — the three
 * fields the simulator does read (`symbols`, `direction`,
 * `entrySensitivity`) now come from the assignment — without implementing
 * behaviour for the six it does not.
 */
export function effectiveStrategy(route: AccountRoute): StrategyProfile {
  const c = route.config;

  // A legacy route trades the strategy as stored. Only `accountIds` is
  // narrowed, because that is a routing fact rather than a configuration
  // one. Nothing is copied out of the strategy and back again — an
  // unconfigured account's behaviour before A4 was "whatever the strategy
  // says", and it still is, byte for byte.
  if (c === null) return { ...route.strategy, accountIds: [route.accountId] };

  return {
    ...route.strategy,
    accountIds: [route.accountId],
    kind: c.kind,
    symbols: [...c.symbols],
    direction: c.direction,
    timeframe: c.timeframe,
    sessions: [...c.sessions],
    customWindow: { ...c.customWindow },
    trendFilter: c.trendFilter,
    volatilityFilter: c.volatilityFilter,
    spreadLimitPoints: c.spreadLimitPoints,
    cooldownSeconds: c.cooldownSeconds,
    newsBlackout: c.newsBlackout,
    entrySensitivity: c.entrySensitivity,
  };
}
