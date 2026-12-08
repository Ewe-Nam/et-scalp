import type { BrokerAccount, RiskRuleSet, ValidationIssue } from "../types";
import { ACCOUNT_STATUS_LABEL } from "../accounts/status";
import type { FeedState } from "../store/useDesk";
import { errorsOf } from "./validate";

export interface PreflightCheck {
  id: string;
  label: string;
  passed: boolean;
  detail: string;
  /** What the operator should do when the check fails. */
  remedy?: string;
}

/** A feed is considered current if it updated within this window. */
export const STALE_DATA_SECONDS = 180;

export interface PreflightInput {
  account: BrokerAccount | undefined;
  rules: RiskRuleSet;
  issues: ValidationIssue[];
  feed: FeedState;
  now: number;
}

export function runPreflight({
  account,
  rules,
  issues,
  feed,
  now,
}: PreflightInput): PreflightCheck[] {
  const errors = errorsOf(issues);

  return [
    {
      id: "account-connected",
      // Not "Account connected". Nothing in this build connects to a broker,
      // and a row reading connected beside a real broker's name is how an
      // operator comes to look for these simulated trades in a real account.
      label: "Simulated feed live",
      passed: !!account && account.status === "Connected" && account.enabled,
      detail: account
        ? account.enabled
          ? `${account.label} — ${ACCOUNT_STATUS_LABEL[account.status]}`
          : `${account.label} is disabled`
        : "No account selected",
      remedy: "Enable the account. This is the simulated feed, not a broker connection.",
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
    /*
     * This check used to read `account.lastUpdate`, a field the price ticker
     * set itself on every tick - so it passed whenever the desk was running,
     * whatever the prices were worth. It now asks the feed.
     *
     * Simulated does not fail. The whole desk is a simulation, and a build
     * with no credentials configured still has to be usable; what it must not
     * do is imply the prices are real. So the check passes and says plainly
     * what it is passing on. A feed that was configured and then broke is a
     * different matter, and fails.
     */
    priceDataCheck(feed, now),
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

/**
 * Whether the desk can trust the prices it is marking against.
 *
 * Three outcomes rather than two, because "no feed configured" and "the feed
 * stopped answering" need different words and different remedies, and lumping
 * them together is how an outage gets read as an unfinished setup.
 */
function priceDataCheck(feed: FeedState, now: number): PreflightCheck {
  const ageSeconds = feed.fetchedAt === null ? Infinity : (now - feed.fetchedAt) / 1000;

  if (feed.status === "live") {
    const unpriced = feed.unsupported.length;
    return {
      id: "data-current",
      label: "Price data current",
      passed: true,
      detail: `${feed.source ?? "Feed"} — read ${Math.round(ageSeconds)}s ago${
        unpriced ? `, ${unpriced} symbol(s) unpriced` : ""
      }`,
      remedy: unpriced
        ? "Symbols the feed cannot price stay simulated and are labelled on the desk."
        : undefined,
    };
  }

  if (feed.status === "stale") {
    return {
      id: "data-current",
      label: "Price data current",
      passed: false,
      detail:
        feed.failure === "unauthorized"
          ? "Feed rejected the token — prices are frozen"
          : feed.failure === "misconfigured"
            ? "Feed rejected the account — prices are frozen"
            : feed.failure === "rate-limited"
              ? "Feed rate-limited — prices are frozen"
              : `No answer from the feed${
                  Number.isFinite(ageSeconds) ? ` for ${Math.round(ageSeconds)}s` : ""
                } — prices are frozen`,
      remedy:
        feed.failure === "unauthorized"
          ? "Check the feed token. Positions are held at their last known price and are not being marked."
          : feed.failure === "misconfigured"
            ? "Check the feed account id. Positions are held at their last known price and are not being marked."
            : "Check the feed credentials and connectivity. Positions are held at their last known price and are not being marked.",
    };
  }

  return {
    id: "data-current",
    label: "Price data current",
    passed: true,
    detail: "Simulated prices — no market feed configured",
    remedy: "Configure a price feed to mark positions against the market.",
  };
}
