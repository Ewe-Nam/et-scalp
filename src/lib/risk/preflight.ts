import type { BrokerAccount, RiskRuleSet, ValidationIssue } from "../types";
import { errorsOf } from "./validate";

export interface PreflightCheck {
  id: string;
  label: string;
  passed: boolean;
  detail: string;
  /** What the operator should do when the check fails. */
  remedy?: string;
}

/** Simulated feed is considered current if it updated within this window. */
export const STALE_DATA_SECONDS = 180;

export interface PreflightInput {
  account: BrokerAccount | undefined;
  rules: RiskRuleSet;
  issues: ValidationIssue[];
  now: number;
}

export function runPreflight({ account, rules, issues, now }: PreflightInput): PreflightCheck[] {
  const lastUpdateAge = account ? (now - new Date(account.lastUpdate).getTime()) / 1000 : Infinity;
  const errors = errorsOf(issues);

  return [
    {
      id: "account-connected",
      label: "Account connected",
      passed: !!account && account.status === "Connected" && account.enabled,
      detail: account
        ? account.enabled
          ? `${account.label} — ${account.status}`
          : `${account.label} is disabled`
        : "No account selected",
      remedy: "Enable the account and wait for the connection status to read Connected.",
    },
    {
      id: "paper-mode",
      label: "Paper mode confirmed",
      passed: !!account && account.mode === "Paper",
      detail: account ? `Mode: ${account.mode}` : "No account selected",
      remedy: "Set the account mode to Paper. Live execution is disabled in this release.",
    },
    {
      id: "stop-loss",
      label: "Stop loss configured",
      passed: rules.stopLossPips > 0,
      detail: rules.stopLossPips > 0 ? `${rules.stopLossPips} pips` : "Not configured",
      remedy: "Set a stop-loss distance in Position Control.",
    },
    {
      id: "daily-loss",
      label: "Daily loss limit configured",
      passed: rules.dailyLossLimit > 0,
      detail: rules.dailyLossLimit > 0 ? `${rules.dailyLossLimit} ${account?.currency ?? "USD"}` : "Not configured",
      remedy: "Set a daily loss limit in Position Control.",
    },
    {
      id: "max-exposure",
      label: "Maximum exposure configured",
      passed: rules.maxAccountExposurePct > 0 && rules.maxAccountExposurePct <= 100,
      detail:
        rules.maxAccountExposurePct > 0
          ? `${rules.maxAccountExposurePct}% of equity`
          : "Not configured",
      remedy: "Set a maximum account exposure between 1% and 100%.",
    },
    {
      id: "data-current",
      label: "Price data current",
      passed: lastUpdateAge <= STALE_DATA_SECONDS,
      detail: account
        ? lastUpdateAge <= STALE_DATA_SECONDS
          ? `Updated ${Math.round(lastUpdateAge)}s ago`
          : `Last update ${Math.round(lastUpdateAge)}s ago (limit ${STALE_DATA_SECONDS}s)`
        : "No feed",
      remedy: "Wait for a fresh simulated tick, or pick an account with a current feed.",
    },
    {
      id: "risk-valid",
      label: "No risk validation failures",
      passed: errors.length === 0,
      detail: errors.length === 0 ? "All rules valid" : `${errors.length} blocking issue(s)`,
      remedy: "Resolve the blocking issues listed in Position Control.",
    },
  ];
}

export const preflightPassed = (checks: PreflightCheck[]) => checks.every((c) => c.passed);
