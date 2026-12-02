/**
 * Compliance rule evaluator.
 *
 * Reads the rule rows (data) plus the account's operator-maintained profile and
 * its effective risk rules, and reports an outcome per rule. It never consults a
 * provider and never asserts that an account *is* compliant — only that the
 * settings the operator maintains are, or are not, consistent with the rules the
 * operator recorded.
 *
 * Wording policy: no bare "approved", "safe", "compliant" or "allowed".
 */

import type {
  BrokerAccount,
  ComplianceEvaluation,
  ComplianceRule,
  ComplianceStatus,
  ProviderPolicy,
  RiskRuleSet,
  RuleOutcome,
  RuleResult,
} from "../types";
import { findProvider } from "./providers";
import { rulesForAccount } from "./rules";
import { holdsBelow, plural, type ActivityStats } from "./activity";

export interface ComplianceContext {
  account: BrokerAccount;
  providers: ProviderPolicy[];
  rules: ComplianceRule[];
  /** Effective risk rules resolved for this account. */
  risk: RiskRuleSet;
  strategyId: string | null;
  symbol: string | null;
  /** Seconds since the account's last simulated data refresh. */
  dataAgeSeconds: number;
  /**
   * Observed simulated activity for this account. Behaviour rules are measured
   * against this as well as against the configured limits; null means no
   * activity summary was supplied and only configuration is checked.
   */
  activity?: ActivityStats | null;
}

const num = (v: ComplianceRule["value"]): number | null =>
  typeof v === "number" && Number.isFinite(v) ? v : null;

/** A sub-15-second holding target is treated as tick-scalping behaviour. */
const TICK_SCALP_SECONDS = 15;
const STALE_SECONDS = 180;

function evaluateRule(rule: ComplianceRule, ctx: ComplianceContext): RuleResult {
  const { account, risk } = ctx;
  const profile = account.compliance;
  const provider = findProvider(ctx.providers, account.providerId);

  const r = (
    outcome: RuleOutcome,
    detail: string,
    remedy?: string,
    evidence?: string,
  ): RuleResult => ({
    rule,
    outcome,
    detail,
    remedy,
    evidence,
  });

  const act = ctx.activity ?? null;
  /** Standard evidence line when a behaviour rule has nothing to measure yet. */
  const noActivity = act
    ? `No simulated trades closed in the last ${act.lookbackHours}h.`
    : "No simulated activity summary available.";

  if (!rule.enabled && !rule.locked) {
    return r("not-applicable", "Turned off in your rule settings — not evaluated.");
  }

  const fail: RuleOutcome = rule.severity === "blocking" ? "block" : "warn";

  switch (rule.key) {
    case "paper-trading-only":
      return account.mode === "Paper"
        ? r("pass", "Account is in Paper mode. No order reaches a broker in this release.")
        : r(
            "block",
            "Account is not in Paper mode. This build only simulates orders.",
            "Set the account mode back to Paper.",
          );

    case "account-eligibility-review": {
      if (account.kind !== "prop-firm") {
        return r("not-applicable", "Standard broker account — no prop-firm profile applies.");
      }
      if (!profile) {
        return r(
          "block",
          "No compliance profile recorded for this account.",
          "Open the account and complete the compliance profile step.",
        );
      }
      const missing: string[] = [];
      if (!profile.program) missing.push("program");
      if (!profile.phase) missing.push("phase");
      if (!profile.accountSize) missing.push("account size");
      if (!profile.region) missing.push("region");
      if (profile.eaAddon === "unknown") missing.push("EA add-on state");
      if (profile.vpsAddon === "unknown") missing.push("VPS add-on state");
      if (!profile.ruleSourceRef.trim()) missing.push("rule source reference");
      if (!profile.lastVerified) missing.push("rule verification date");
      if (missing.length) {
        return r(
          fail,
          `Profile incomplete — missing ${missing.join(", ")}.`,
          "Complete the remaining fields in the compliance profile.",
        );
      }
      if (!profile.rulesConfirmed) {
        return r(
          fail,
          "You have not yet confirmed that you checked the provider's current rules.",
          "Verify the rules with the provider, then tick the confirmation in the compliance profile.",
        );
      }
      if (profile.reviewState === "review-required") {
        return r(
          fail,
          "Account is still marked Compliance review required.",
          "Review the rules below, then set the account to Configured as eligible.",
        );
      }
      if (profile.reviewState === "restricted") {
        return r(
          fail,
          "You have marked this account Restricted.",
          "Change the review state once you have resolved the restriction.",
        );
      }
      return r(
        "pass",
        "Profile complete and marked Configured as eligible by you — verify current provider rules.",
      );
    }

    case "platform-permitted": {
      if (account.kind !== "prop-firm") {
        return r("not-applicable", "Standard broker account — no provider platform policy applies.");
      }
      const pol = provider?.platforms[account.platform];
      if (!pol) {
        return r(
          fail,
          `No platform policy recorded for ${account.platform}.`,
          "Add a policy for this platform in the provider settings.",
        );
      }
      if (pol.automation === "manual-only") {
        return r(
          fail,
          `${account.platform} is configured as manual-only for ${provider?.name ?? "this provider"}.`,
          "If you have independently verified that automation is permitted, update the platform policy yourself.",
        );
      }
      return r(
        "pass",
        `${account.platform} is configured as potentially automation-capable${
          pol.userOverridden ? " (policy edited by you)" : ""
        } — verify current provider rules.`,
      );
    }

    case "ea-addon-confirmed": {
      if (account.kind !== "prop-firm") return r("not-applicable", "Standard broker account.");
      if (!profile) return r(fail, "No compliance profile recorded.");
      if (profile.eaAddon === "yes")
        return r("pass", "You have recorded the EA add-on as enabled on this account.");
      if (profile.eaAddon === "no")
        return r(
          fail,
          "You have recorded the EA add-on as not enabled.",
          "Enable the add-on with the provider, or leave this account manual-only.",
        );
      return r(
        fail,
        "EA add-on state is unknown.",
        "Check with the provider and record yes or no in the compliance profile.",
      );
    }

    case "vps-agent-health": {
      if (ctx.dataAgeSeconds > STALE_SECONDS) {
        return r(
          fail,
          `Simulated data for this account is ${Math.round(ctx.dataAgeSeconds)}s old.`,
          "Wait for a fresh refresh, or check the account connection.",
        );
      }
      if (account.status !== "Connected") {
        return r(fail, `Account connection is ${account.status}.`, "Reconnect the account.");
      }
      if (profile?.vpsAddon === "unknown") {
        return r(fail, "VPS add-on state is unknown.", "Record yes or no in the compliance profile.");
      }
      return r("pass", "Account connection is live and its simulated data is current.");
    }

    case "strategy-identity-required":
      return ctx.strategyId
        ? r("pass", "A named strategy profile is selected for this run.")
        : r(fail, "No strategy profile is selected.", "Choose a strategy in the Strategy workspace.");

    case "min-holding-time": {
      const min = num(rule.value);
      if (min === null) return r("unknown", "No threshold recorded for this rule.");
      if (risk.minHoldingSeconds <= 0)
        return r(fail, "No minimum holding time is configured.", "Set one in Position Control → Compliance limits.");

      // The binding floor is whichever of the two is stricter: the limit you
      // recorded for the program, or the one you configured for the account.
      const floor = Math.max(min, risk.minHoldingSeconds);
      const short = act ? holdsBelow(act, floor) : 0;

      if (short > 0 && act) {
        return r(
          fail,
          `${plural(short, "simulated trade")} closed below the ${floor}s minimum holding time.`,
          "Raise the minimum holding time, lengthen the strategy's exits, or revise the rule after verifying it with the provider.",
          `Shortest observed hold ${Math.round(act.shortestHoldSeconds ?? 0)}s across ${plural(
            act.holdSeconds.length,
            "closed trade",
          )} in the last ${act.lookbackHours}h.`,
        );
      }

      if (risk.minHoldingSeconds < min) {
        return r(
          fail,
          `Configured minimum holding time is ${risk.minHoldingSeconds}s, below your ${min}s threshold.`,
          "Raise the minimum holding time, or revise the rule after verifying it with the provider.",
          act && act.shortestHoldSeconds !== null
            ? `Shortest observed hold ${Math.round(act.shortestHoldSeconds)}s.`
            : noActivity,
        );
      }

      return r(
        "pass",
        `Configured minimum holding time is ${risk.minHoldingSeconds}s (threshold ${min}s).`,
        undefined,
        act && act.shortestHoldSeconds !== null
          ? `Shortest observed hold ${Math.round(act.shortestHoldSeconds)}s across ${plural(
              act.holdSeconds.length,
              "closed trade",
            )} in the last ${act.lookbackHours}h — above the ${floor}s floor.`
          : noActivity,
      );
    }

    case "max-trades-per-hour": {
      const cap = num(rule.value);
      if (cap === null) return r("unknown", "No threshold recorded for this rule.");
      const limit = Math.min(cap, risk.maxTradesPerHour);
      const observed = act?.tradesLastHour ?? 0;

      if (act && observed > limit) {
        return r(
          fail,
          `${plural(observed, "simulated trade")} opened in the last hour, above the ${limit}/hour limit in force.`,
          "Lower the entry rate — widen the cooldown or reduce entry sensitivity in the Strategy workspace.",
          `${observed}/hour. Configured cap ${risk.maxTradesPerHour}/hour; recorded rule threshold ${cap}/hour.`,
        );
      }

      if (risk.maxTradesPerHour > cap) {
        return r(
          fail,
          `Configured cap is ${risk.maxTradesPerHour}/hour, above your ${cap}/hour limit.`,
          "Lower the trade-frequency cap in Position Control.",
          `${observed} simulated ${observed === 1 ? "trade" : "trades"} in the last hour.`,
        );
      }

      return r(
        "pass",
        `Configured cap is ${risk.maxTradesPerHour}/hour (limit ${cap}).`,
        undefined,
        `${observed}/hour against the ${limit}/hour limit in force.`,
      );
    }

    case "max-orders-per-minute": {
      const cap = num(rule.value);
      if (cap === null) return r("unknown", "No threshold recorded for this rule.");
      const limit = Math.min(cap, risk.maxOrdersPerMinute);
      const observed = act?.ordersLastMinute ?? 0;

      if (act && observed > limit) {
        return r(
          fail,
          `${plural(observed, "simulated order")} submitted in the last minute, above the ${limit}/minute limit in force.`,
          "Lower the order rate — raise the cooldown between entries in the Strategy workspace.",
          `${observed}/minute. Configured cap ${risk.maxOrdersPerMinute}/minute; recorded rule threshold ${cap}/minute.`,
        );
      }

      if (risk.maxOrdersPerMinute > cap) {
        return r(
          fail,
          `Configured cap is ${risk.maxOrdersPerMinute}/minute, above your ${cap}/minute limit.`,
          "Lower the order-frequency cap in Position Control.",
          `${observed} simulated ${observed === 1 ? "order" : "orders"} in the last minute.`,
        );
      }

      return r(
        "pass",
        `Configured cap is ${risk.maxOrdersPerMinute}/minute (limit ${cap}).`,
        undefined,
        `${observed}/minute against the ${limit}/minute limit in force.`,
      );
    }

    case "no-tick-scalping": {
      const ticks = act ? holdsBelow(act, TICK_SCALP_SECONDS) : 0;

      if (ticks > 0 && act) {
        return r(
          fail,
          `${plural(ticks, "simulated trade")} closed within ${TICK_SCALP_SECONDS}s of entry.`,
          "Lengthen the strategy's exits and raise the minimum holding time in Position Control.",
          `Shortest observed hold ${Math.round(act.shortestHoldSeconds ?? 0)}s, against the ${TICK_SCALP_SECONDS}s tick-scalping threshold used here.`,
        );
      }

      if (risk.minHoldingSeconds < TICK_SCALP_SECONDS) {
        return r(
          fail,
          `Minimum holding time of ${risk.minHoldingSeconds}s is at or below the ${TICK_SCALP_SECONDS}s tick-scalping threshold used here.`,
          "Raise the minimum holding time in Position Control.",
          act && act.shortestHoldSeconds !== null
            ? `Shortest observed hold ${Math.round(act.shortestHoldSeconds)}s.`
            : noActivity,
        );
      }

      return r(
        "pass",
        `Minimum holding time of ${risk.minHoldingSeconds}s is above the ${TICK_SCALP_SECONDS}s tick-scalping threshold used here.`,
        undefined,
        act && act.shortestHoldSeconds !== null
          ? `No simulated trade closed inside ${TICK_SCALP_SECONDS}s in the last ${act.lookbackHours}h.`
          : noActivity,
      );
    }

    case "no-copy-trading":
      return r("pass", "This build has no copy-trading or mirroring feature.");

    case "no-cross-account-hedging":
      return r("pass", "Risk, limits and simulated positions are scoped to a single account.");

    case "no-third-party-messaging":
      return r("pass", "This build has no third-party messaging integration.");

    case "daily-loss-cap": {
      if (risk.dailyLossLimit <= 0)
        return r(fail, "No daily loss limit is configured.", "Set one in Position Control.");
      const pct = num(rule.value);
      const size = profile?.accountSize ?? 0;
      if (pct === null || !size)
        return r(
          "pass",
          `A daily loss limit of ${risk.dailyLossLimit} is configured. No percentage cap recorded to compare it against.`,
        );
      const allowed = (pct / 100) * size;
      return risk.dailyLossLimit <= allowed
        ? r(
            "pass",
            `Configured limit ${risk.dailyLossLimit} is within the ${pct}% of ${size} (${allowed.toFixed(0)}) you recorded.`,
          )
        : r(
            fail,
            `Configured limit ${risk.dailyLossLimit} exceeds the ${pct}% of ${size} (${allowed.toFixed(0)}) you recorded.`,
            "Lower the daily loss limit, or revise the recorded cap after verifying it.",
          );
    }

    case "max-drawdown-cap": {
      if (risk.maxDrawdownPct <= 0)
        return r(fail, "No maximum drawdown limit is configured.", "Set one in Position Control.");
      const pct = num(rule.value);
      if (pct === null)
        return r("pass", `A maximum drawdown of ${risk.maxDrawdownPct}% is configured.`);
      return risk.maxDrawdownPct <= pct
        ? r("pass", `Configured drawdown limit ${risk.maxDrawdownPct}% is within your ${pct}% cap.`)
        : r(
            fail,
            `Configured drawdown limit ${risk.maxDrawdownPct}% exceeds your ${pct}% cap.`,
            "Lower the drawdown limit, or revise the recorded cap after verifying it.",
          );
    }

    case "account-exposure-cap": {
      const cap = num(rule.value);
      if (cap === null) return r("unknown", "No threshold recorded for this rule.");
      const limit = Math.min(cap, risk.maxConcurrentExposurePct);
      const observed = act?.exposurePct ?? 0;
      const observedLine = act
        ? `Committed margin across ${plural(act.openPositions, "open simulated position")} is ${observed.toFixed(1)}% of equity.`
        : "No simulated exposure summary available.";

      if (act && observed > limit) {
        return r(
          fail,
          `Open simulated exposure is ${observed.toFixed(1)}% of equity, above the ${limit}% limit in force.`,
          "Close or reduce simulated positions, or lower position sizing in Position Control.",
          `${observedLine} Configured cap ${risk.maxConcurrentExposurePct}%; recorded rule threshold ${cap}%.`,
        );
      }

      if (risk.maxConcurrentExposurePct > cap) {
        return r(
          fail,
          `Configured exposure cap ${risk.maxConcurrentExposurePct}% exceeds your ${cap}% limit.`,
          "Lower the concurrent exposure cap in Position Control.",
          observedLine,
        );
      }

      return r(
        "pass",
        `Configured exposure cap ${risk.maxConcurrentExposurePct}% is within your ${cap}% limit.`,
        undefined,
        observedLine,
      );
    }

    default:
      return r("unknown", "No evaluator is registered for this rule key.");
  }
}

/** Rules measured against observed simulated behaviour, not only configuration. */
export const BEHAVIOUR_KEYS: string[] = [
  "min-holding-time",
  "max-trades-per-hour",
  "max-orders-per-minute",
  "no-tick-scalping",
  "account-exposure-cap",
];

export function evaluateCompliance(ctx: ComplianceContext): ComplianceEvaluation {
  const applicable = rulesForAccount(
    ctx.rules,
    ctx.account.providerId,
    ctx.account.id,
    ctx.strategyId,
    ctx.symbol,
  );

  const results = applicable.map((rule) => evaluateRule(rule, ctx));
  const passed = results.filter((x) => x.outcome === "pass");
  const warnings = results.filter((x) => x.outcome === "warn");
  const blocks = results.filter((x) => x.outcome === "block");
  const unknowns = results.filter((x) => x.outcome === "unknown");

  const profile = ctx.account.compliance;
  const isProp = ctx.account.kind === "prop-firm";

  let status: ComplianceStatus;
  let statusDetail: string;

  if (isProp && profile?.reviewState === "restricted") {
    status = "Restricted";
    statusDetail = "You have marked this account Restricted. Simulated bot controls stay disabled.";
  } else if (blocks.some((b) => b.rule.key === "platform-permitted")) {
    status = "Restricted";
    statusDetail = `${ctx.account.platform} is configured as manual-only for this account. Change the platform policy only after verifying it yourself.`;
  } else if (blocks.some((b) => BEHAVIOUR_KEYS.includes(b.rule.key) && b.evidence)) {
    // An observed breach outranks an incomplete review: the desk has already
    // behaved in a way the recorded rules do not allow.
    status = "Rule Breach";
    const first = blocks.find((b) => BEHAVIOUR_KEYS.includes(b.rule.key));
    statusDetail = `Simulated activity breached a configured rule — ${first?.detail ?? ""} Simulated bot controls stay disabled.`;
  } else if (
    blocks.some((b) =>
      ["account-eligibility-review", "ea-addon-confirmed"].includes(b.rule.key),
    )
  ) {
    status = "Review Required";
    statusDetail =
      "Compliance review is incomplete for this account. Simulated bot controls stay disabled until it is finished.";
  } else if (blocks.length > 0) {
    status = "Rule Breach";
    statusDetail = `${blocks.length} configured rule${blocks.length === 1 ? "" : "s"} currently fail${
      blocks.length === 1 ? "s" : ""
    } against your settings.`;
  } else if (isProp) {
    status = "Eligible";
    statusDetail =
      "Configured as eligible under your user-maintained settings — verify current provider rules before relying on this.";
  } else {
    status = "Eligible";
    statusDetail = "Standard broker account. Only the build-wide paper-trading restriction applies.";
  }

  return {
    status,
    statusDetail,
    results,
    passed,
    warnings,
    blocks,
    unknowns,
    startPermitted: blocks.length === 0,
    blockedReasons: blocks.map((b) => `${b.rule.name}: ${b.detail}`),
    lastVerified: profile?.lastVerified ?? null,
  };
}

/** Tone token for a status, matching the Badge component's vocabulary. */
export const STATUS_TONE: Record<ComplianceStatus, "long" | "warn" | "short" | "neutral"> = {
  Eligible: "long",
  "Review Required": "warn",
  Restricted: "neutral",
  "Rule Breach": "short",
};
