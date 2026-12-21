/**
 * Reading assignments: the derived `accountIds` view, legacy strategies, and
 * same-provider duplicate detection.
 *
 * Master 04B §3.3 makes `accountIds` *derived* rather than authoritative, and
 * keeps the field for one release *"so existing desks and tests keep
 * working"*. That is the whole job of this file: assignments are the truth
 * for anything written from A3 onward, `accountIds` is the view everything
 * downstream still reads, and a strategy that predates A3 keeps working
 * exactly as it did.
 *
 * Nothing here widens a permission. `derivedAccountIds` can only ever return
 * a subset of what the operator assigned, and every account in it still has
 * to pass the full A2 admission gate — eligibility, provider policy,
 * evidence, risk — before anything opens.
 */

import type { BrokerAccount, ProviderPolicy, StrategyProfile } from "../types";
import type { AssignmentBlock, StrategyAssignment } from "./assignment";

/* ------------------------------------------------------------ legacy view */

/**
 * Does this strategy have real assignment records, or only legacy
 * `accountIds`?
 *
 * A strategy written before A3 has `accountIds` and no assignments. It must
 * keep working — §3.4 forbids both silently dropping its accounts and
 * silently inventing configured assignments for them with fabricated
 * fingerprints. So it keeps using its `accountIds` verbatim, and the operator
 * is shown that those are legacy until they choose to configure them.
 */
export function hasAssignments(
  strategyId: string,
  assignments: readonly StrategyAssignment[],
): boolean {
  return assignments.some((a) => a.strategyId === strategyId);
}

/**
 * A read-only stand-in for a legacy account assignment.
 *
 * Deliberately **not** a `StrategyAssignment`: it has no id, no config and no
 * fingerprint, because it has none of those things. Manufacturing them would
 * be claiming the operator configured something they did not, and claiming a
 * distinctness the desk cannot demonstrate. It exists so the UI can list
 * legacy accounts beside configured ones and label them honestly.
 */
export interface LegacyAssignmentView {
  kind: "legacy";
  strategyId: string;
  accountId: string;
}

/** Legacy accounts of a strategy: those in `accountIds` with no assignment. */
export function legacyAssignments(
  strategy: StrategyProfile,
  assignments: readonly StrategyAssignment[],
): LegacyAssignmentView[] {
  const configured = new Set(
    assignments.filter((a) => a.strategyId === strategy.id).map((a) => a.accountId),
  );
  return strategy.accountIds
    .filter((id) => !configured.has(id))
    .map((accountId) => ({ kind: "legacy" as const, strategyId: strategy.id, accountId }));
}

/* ---------------------------------------------------------- derived view */

/** An assignment is usable only when it is on and nothing blocks it. */
export function assignmentUsable(a: StrategyAssignment): boolean {
  return a.enabled && a.compliance.blocks.length === 0;
}

/**
 * The compatibility `accountIds` for a strategy.
 *
 * Two shapes, and which applies is decided by whether assignments exist for
 * this strategy at all — never by merging the two, which would let a disabled
 * assignment be resurrected by the legacy list it replaced:
 *
 *  - **No assignments** → the stored `accountIds`, untouched. A legacy
 *    strategy behaves exactly as it did before A3.
 *  - **Any assignments** → the accounts of the usable ones, plus any legacy
 *    accounts the operator has not converted yet. Converting one account does
 *    not silently unassign the others, which §3.4 forbids.
 *
 * Order follows the strategy's existing `accountIds` first, so a derived view
 * of an unchanged strategy is identical to what was stored — including for
 * tests that compare arrays.
 */
export function derivedAccountIds(
  strategy: StrategyProfile,
  assignments: readonly StrategyAssignment[],
): string[] {
  const mine = assignments.filter((a) => a.strategyId === strategy.id);
  if (mine.length === 0) return [...strategy.accountIds];

  const configured = new Set(mine.map((a) => a.accountId));
  const usable = new Set(mine.filter(assignmentUsable).map((a) => a.accountId));
  // Legacy accounts: in `accountIds`, never given an assignment.
  const legacy = strategy.accountIds.filter((id) => !configured.has(id));

  const ordered = [
    ...strategy.accountIds.filter((id) => usable.has(id) || legacy.includes(id)),
    ...mine.filter(assignmentUsable).map((a) => a.accountId),
  ];
  return [...new Set(ordered)];
}

/** `accountIds` refreshed on every strategy from the current assignments. */
export function withDerivedAccountIds(
  strategies: readonly StrategyProfile[],
  assignments: readonly StrategyAssignment[],
): StrategyProfile[] {
  return strategies.map((s) => {
    const next = derivedAccountIds(s, assignments);
    const same =
      next.length === s.accountIds.length && next.every((id, i) => id === s.accountIds[i]);
    return same ? s : { ...s, accountIds: next };
  });
}

/* ------------------------------------------------- duplicate fingerprints */

/**
 * Does this provider's policy still leave the distinct-configuration
 * restriction standing?
 *
 * Read from the provider registry rather than hardcoded, so the rule follows
 * the policy data. FundedNext's `strategy-identity-required` is the case this
 * exists for, and its restriction is `appliesWhileUnverified`, so it binds
 * until evidence resolves it — which is the restrictive reading Master 04C.1
 * settled on and A3 must preserve.
 */
export function requiresDistinctConfigs(
  providerId: string | null,
  providers: readonly ProviderPolicy[],
): boolean {
  if (!providerId) return false;
  const policy = providers.find((p) => p.id === providerId);
  return (policy?.restrictions ?? []).some(
    (r) => r.key === "strategy-identity-required" && r.appliesWhileUnverified,
  );
}

export interface DuplicateGroup {
  providerId: string;
  configFingerprint: string;
  /** Assignment ids sharing this fingerprint on this provider. */
  assignmentIds: string[];
}

/**
 * Enabled assignments that share a fingerprint with another assignment on an
 * account of the same provider.
 *
 * Same **provider**, not same account: the restriction is about running one
 * configuration across a provider's accounts. Two accounts at different
 * providers sharing a fingerprint is not this rule's business and is not
 * flagged. An account with no provider declared is skipped here — it is
 * refused by `providerPermits()` long before this matters, and flagging it
 * twice would say the wrong thing about why.
 *
 * This detects and reports. It does not decide: `applyDuplicateBlocks` turns
 * a group into blocks, and the blocks only ever narrow.
 */
export function duplicateFingerprints(
  assignments: readonly StrategyAssignment[],
  accounts: readonly BrokerAccount[],
  providers: readonly ProviderPolicy[],
): DuplicateGroup[] {
  const providerOf = new Map(accounts.map((a) => [a.id, a.providerId] as const));
  const groups = new Map<string, { providerId: string; fingerprint: string; ids: string[] }>();

  for (const a of assignments) {
    if (!a.enabled) continue;
    const providerId = providerOf.get(a.accountId) ?? null;
    if (!requiresDistinctConfigs(providerId, providers)) continue;

    const key = `${providerId}\u0000${a.configFingerprint}`;
    const existing = groups.get(key);
    if (existing) existing.ids.push(a.id);
    else
      groups.set(key, {
        providerId: providerId as string,
        fingerprint: a.configFingerprint,
        ids: [a.id],
      });
  }

  return [...groups.values()]
    .filter((g) => g.ids.length > 1)
    .map((g) => ({
      providerId: g.providerId,
      configFingerprint: g.fingerprint,
      assignmentIds: [...g.ids].sort(),
    }));
}

/**
 * Stamp `duplicate-config` onto every assignment in a duplicate group, and
 * clear it from those no longer in one.
 *
 * Only this block is added or removed here. A block raised for another reason
 * — a malformed config, a fingerprint that did not verify — is left exactly
 * as it was, because this function has nothing to say about those and
 * recomputing them from here would quietly clear a fault it never checked.
 */
export function applyDuplicateBlocks(
  assignments: readonly StrategyAssignment[],
  accounts: readonly BrokerAccount[],
  providers: readonly ProviderPolicy[],
  now: number,
): StrategyAssignment[] {
  const flagged = new Set(
    duplicateFingerprints(assignments, accounts, providers).flatMap((g) => g.assignmentIds),
  );

  return assignments.map((a) => {
    const had = a.compliance.blocks.includes("duplicate-config");
    const should = flagged.has(a.id);
    if (had === should) return a;

    const blocks: AssignmentBlock[] = should
      ? [...a.compliance.blocks, "duplicate-config"]
      : a.compliance.blocks.filter((b) => b !== "duplicate-config");

    return {
      ...a,
      compliance: { blocks, evaluatedAt: new Date(now).toISOString() },
    };
  });
}
