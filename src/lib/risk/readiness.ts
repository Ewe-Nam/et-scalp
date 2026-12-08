/**
 * Unified readiness.
 *
 * The operational pre-flight checks and the compliance rules used to be scored
 * separately, which let the desk report "7 / 7 passed" while the simulated bot
 * was in fact blocked. Readiness is now one list and one score: every condition
 * that gates a simulated start appears as a row, and the headline number counts
 * all of them.
 *
 * Nothing here decides whether a provider permits automation. It reports which
 * of the operator's own recorded requirements are outstanding.
 */

import type { BrokerAccount, ComplianceEvaluation, StrategyProfile } from "../types";
import { describeEntryBlock } from "../sim/signals";
import type { PreflightCheck } from "./preflight";

export type ReadinessKind = "operational" | "compliance" | "authorization";

/** Where the operator goes to clear this row. */
export type ReadinessTarget =
  | "compliance"
  | "position-control"
  | "account"
  | "strategy"
  | "none";

export interface ReadinessCheck extends PreflightCheck {
  kind: ReadinessKind;
  /** Short imperative label for the row's action, where one applies. */
  action?: string;
  target: ReadinessTarget;
}

export interface Readiness {
  checks: ReadinessCheck[];
  passed: number;
  total: number;
  /** Failing rows. Each one blocks a simulated start. */
  actionsRequired: number;
  /** True only when every row passes. */
  ready: boolean;
  /** Failing rows that came from the compliance rule set. */
  complianceMissing: number;
  /** "7 / 12 passed, 5 actions required" */
  summary: string;
  /** The failing rows, in the order they should be worked through. */
  failing: ReadinessCheck[];
}

const OPERATIONAL_TARGET: Record<string, ReadinessTarget> = {
  "account-connected": "account",
  "paper-mode": "account",
  "stop-loss": "position-control",
  "daily-loss": "position-control",
  "max-exposure": "position-control",
  "data-current": "none",
  "risk-valid": "position-control",
};

export function buildReadiness(
  preflight: PreflightCheck[],
  compliance: ComplianceEvaluation,
  account: BrokerAccount | undefined,
  strategy: StrategyProfile | undefined,
): Readiness {
  const operational: ReadinessCheck[] = preflight.map((c) => ({
    ...c,
    kind: "operational",
    target: OPERATIONAL_TARGET[c.id] ?? "none",
    action: c.passed ? undefined : "Open Position Control",
  }));

  // One row per outstanding blocking compliance rule. When none is outstanding
  // a single row stands for the rule set, so compliance is always represented
  // in the score rather than silently absent.
  const complianceRows: ReadinessCheck[] = compliance.blocks.length
    ? compliance.blocks.map((b) => ({
        id: `compliance-${b.rule.id}`,
        kind: "compliance" as const,
        label: b.rule.name,
        passed: false,
        detail: b.detail,
        remedy: b.remedy ?? "Open the compliance details and resolve this requirement.",
        action: "Review requirement",
        target: "compliance" as const,
      }))
    : [
        {
          id: "compliance-clear",
          kind: "compliance" as const,
          label: "Compliance requirements met",
          passed: true,
          detail:
            account?.kind === "prop-firm"
              ? "No blocking rule fails against your recorded settings — verify current provider rules."
              : "Only the build-wide paper-trading restriction applies to this account.",
          target: "none" as const,
        },
      ];

  const authorization: ReadinessCheck = {
    id: "automation-opt-in",
    kind: "authorization",
    label: "Simulated bot controls enabled",
    passed: !!account?.automationEnabled,
    detail: account?.automationEnabled
      ? `Enabled by you for ${account.label}.`
      : `Not enabled for ${account?.label ?? "this account"}.`,
    remedy: "Open the account details, go to Compliance and enable the simulated bot controls.",
    action: account?.automationEnabled ? undefined : "Enable in account details",
    target: "account",
  };

  // The wiring between the account and the strategy the bot trades. It had no
  // row here, which is how a desk could show every check passing while the
  // entry loop had no account it was allowed to touch.
  const block = describeEntryBlock(account, strategy);
  const assignment: ReadinessCheck = {
    id: "strategy-assigned",
    kind: "operational",
    label: "Account assigned to the active strategy",
    passed: !block,
    detail: block
      ? block.detail
      : `${account?.label ?? "This account"} is traded by ${strategy?.name ?? "the active strategy"}.`,
    remedy: block?.remedy,
    action: block ? "Open strategies" : undefined,
    target: "strategy",
  };

  const checks = [...operational, assignment, ...complianceRows, authorization];
  const failing = checks.filter((c) => !c.passed);
  const passed = checks.length - failing.length;

  return {
    checks,
    passed,
    total: checks.length,
    actionsRequired: failing.length,
    ready: failing.length === 0,
    complianceMissing: failing.filter((c) => c.kind === "compliance").length,
    summary: failing.length
      ? `${passed} / ${checks.length} passed, ${failing.length} action${
          failing.length === 1 ? "" : "s"
        } required`
      : `${passed} / ${checks.length} passed`,
    failing,
  };
}
