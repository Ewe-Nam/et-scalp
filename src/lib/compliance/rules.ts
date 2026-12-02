/**
 * Default compliance rule set.
 *
 * Rules are DATA, not code branches. Every rule below is a row the operator can
 * enable, disable, re-scope, re-value and re-source — with one exception, the
 * locked paper-trading restriction, which is a safety property of this build.
 *
 * The engine (./engine.ts) switches on `key`, so adding a rule with a new key
 * means adding one evaluator case; adding another instance of an existing key at
 * a narrower scope needs no code at all.
 *
 * Nothing here is advice. The shipped values are placeholders chosen to be
 * conservative; the account owner must verify them with the provider.
 */

import type { ComplianceRule, RuleScopeKind } from "../types";

const UNVERIFIED = "Not verified — enter your own source";

function rule(
  key: ComplianceRule["key"],
  name: string,
  description: string,
  severity: ComplianceRule["severity"],
  value: ComplianceRule["value"],
  valueKind: ComplianceRule["valueKind"],
  opts: {
    scope?: { kind: RuleScopeKind; key?: string };
    unit?: string;
    locked?: boolean;
    source?: string;
  } = {},
): ComplianceRule {
  const scope = opts.scope ?? { kind: "provider" as RuleScopeKind, key: "fundednext" };
  return {
    id: `rule-${key}-${scope.kind}${scope.key ? `-${scope.key}` : ""}`,
    key,
    name,
    description,
    enabled: true,
    severity,
    scope,
    source: opts.source ?? UNVERIFIED,
    lastVerified: null,
    value,
    valueKind,
    unit: opts.unit,
    locked: opts.locked,
  };
}

export const SEED_RULES: ComplianceRule[] = [
  /* ---------------------------------------------------------- build safety */
  rule(
    "paper-trading-only",
    "Paper trading only",
    "This release simulates orders and never sends them to a broker. This restriction is part of the build and cannot be edited or disabled.",
    "blocking",
    true,
    "boolean",
    { scope: { kind: "global" }, locked: true, source: "Sentinel Trade Desk build policy" },
  ),

  /* ------------------------------------------------- eligibility & platform */
  rule(
    "account-eligibility-review",
    "Account eligibility review required",
    "A prop-firm account stays under review until you record the program, phase, platform, region and add-on state, and confirm you have checked the provider's current rules.",
    "blocking",
    null,
    "none",
  ),
  rule(
    "platform-permitted",
    "Platform permitted for automation",
    "Checks the account's platform against the automation posture recorded in your provider policy. cTrader and Match-Trader ship as manual-only and stay that way until you change the policy yourself.",
    "blocking",
    null,
    "none",
  ),
  rule(
    "ea-addon-confirmed",
    "EA add-on confirmed",
    "Automation on many programs depends on an expert-advisor add-on being enabled on the account. Unknown counts as unconfirmed.",
    "blocking",
    null,
    "none",
  ),
  rule(
    "vps-agent-health",
    "VPS / agent health",
    "Where automation runs on a hosted VPS or a local agent, that host must be reachable and its data current before a simulated run starts.",
    "warning",
    null,
    "none",
  ),
  rule(
    "strategy-identity-required",
    "Strategy identity recorded",
    "A named strategy profile must be selected so every simulated order can be attributed to a declared strategy.",
    "warning",
    null,
    "none",
  ),

  /* ------------------------------------------------------ behaviour limits */
  rule(
    "min-holding-time",
    "Minimum holding time",
    "Guards against sub-threshold holding times. Compared against the minimum holding time configured in Position Control.",
    "blocking",
    60,
    "number",
    { unit: "seconds" },
  ),
  rule(
    "max-trades-per-hour",
    "Maximum trades per hour",
    "Caps how many simulated trades a strategy may open in a rolling hour.",
    "blocking",
    20,
    "number",
    { unit: "trades/hour" },
  ),
  rule(
    "max-orders-per-minute",
    "Maximum orders per minute",
    "Caps order submission rate, including modifications, in a rolling minute.",
    "warning",
    6,
    "number",
    { unit: "orders/minute" },
  ),
  rule(
    "no-tick-scalping",
    "No tick-scalping behaviour",
    "Declares that the configured strategy does not target sub-second or single-tick holding periods. Evaluated against the configured minimum holding time.",
    "blocking",
    null,
    "none",
  ),

  /* ------------------------------------------------- prohibited behaviours */
  rule(
    "no-copy-trading",
    "No copy trading or mirroring",
    "This build has no copy-trading, trade-mirroring or signal-following feature, and none will be added. Recorded here so the restriction is visible and reviewable.",
    "blocking",
    null,
    "none",
    { scope: { kind: "global" } },
  ),
  rule(
    "no-cross-account-hedging",
    "No cross-account hedging",
    "Risk, limits and simulated positions are scoped to a single account. This build never opposes a position on one account with another.",
    "blocking",
    null,
    "none",
    { scope: { kind: "global" } },
  ),
  rule(
    "no-third-party-messaging",
    "No third-party messaging integration",
    "No Telegram, WhatsApp or other third-party messaging integration exists in this build, and none will be added.",
    "blocking",
    null,
    "none",
    { scope: { kind: "global" } },
  ),

  /* ------------------------------------------------------------ risk caps */
  rule(
    "daily-loss-cap",
    "Daily loss cap configured",
    "A daily loss limit must be configured for the account and must not exceed the cap you recorded for the program.",
    "blocking",
    5,
    "number",
    { unit: "% of account size" },
  ),
  rule(
    "max-drawdown-cap",
    "Maximum drawdown cap configured",
    "A maximum drawdown limit must be configured and must not exceed the cap you recorded for the program.",
    "blocking",
    10,
    "number",
    { unit: "% of account size" },
  ),
  rule(
    "account-exposure-cap",
    "Account exposure cap",
    "Caps concurrent committed margin as a percentage of equity for this account.",
    "warning",
    25,
    "number",
    { unit: "% of equity" },
  ),
];

/** Rules that apply to the given provider / account, narrowest scope last. */
export function rulesForAccount(
  rules: ComplianceRule[],
  providerId: string | null,
  accountId: string,
  strategyId?: string | null,
  symbol?: string | null,
): ComplianceRule[] {
  return rules.filter((r) => {
    switch (r.scope.kind) {
      case "global":
        return true;
      case "provider":
        return !!providerId && r.scope.key === providerId;
      case "account":
        return r.scope.key === accountId;
      case "strategy":
        return !!strategyId && r.scope.key === strategyId;
      case "symbol":
        return !!symbol && r.scope.key === symbol;
      default:
        return false;
    }
  });
}

export const SCOPE_LABEL: Record<RuleScopeKind, string> = {
  global: "All accounts",
  provider: "Provider",
  account: "This account",
  strategy: "Strategy",
  symbol: "Symbol",
};
