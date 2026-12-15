/**
 * Whether automation is *permitted* on an account — as opposed to whether the
 * operator has switched it on.
 *
 * ET Scalp has carried `automationEnabled` since the first build, and it has
 * always been an operator preference: a checkbox meaning "I would like the
 * simulated bot to act on this account". It was never a statement that the
 * provider allows it. Master 04A's audit found that gap, and its wording is
 * the requirement this file implements: *do not enable automation merely
 * because the account uses MT5.*
 *
 * So permission is a separate, recorded fact. It has a posture, a human who
 * verified it, a date, a reference to the written evidence, an expiry where
 * the terms are time-bound, and the provider restrictions that human
 * acknowledged. An account nobody has recorded one for is `unverified`, which
 * is manual-only. Automation needs the switch *and* the permission.
 *
 * Everything here fails closed. Missing, expired, malformed and contradictory
 * all give the same answer — no automation — and each gives a distinct reason,
 * because an operator owed a refusal is owed the cause of it.
 *
 * PHASE A1 SCOPE. These functions are pure and fully tested, and nothing in
 * the trading loop calls them yet. Wiring them into `accountGate` is Phase A2,
 * deliberately: every account on a desk stored today lacks an eligibility
 * record, so enforcing this here and now would halt the running paper desk —
 * which the same brief forbids. See the Phase A1 report, §"Migration
 * assessment".
 */

import type {
  AutomationEligibility,
  AutomationPosture,
  BrokerAccount,
  ProviderPolicy,
  ProviderRestriction,
  RuleKey,
} from "../types";

/**
 * What an account without a recorded eligibility carries.
 *
 * Frozen, because it is handed out by `eligibilityOf` to every caller that
 * reads a desk stored before Phase A1, and a caller that mutated it would
 * silently grant permission to every such account at once.
 */
export const UNVERIFIED_ELIGIBILITY: Readonly<AutomationEligibility> = Object.freeze({
  posture: "unverified" as AutomationPosture,
  verified: false,
  verifiedBy: null,
  verifiedAt: null,
  evidenceRef: "",
  expiresAt: null,
  acknowledgedRestrictions: Object.freeze([]) as unknown as RuleKey[],
});

/** The eligibility on an account, or the unverified default. */
export function eligibilityOf(
  account: Pick<BrokerAccount, "automationEligibility">,
): Readonly<AutomationEligibility> {
  return account.automationEligibility ?? UNVERIFIED_ELIGIBILITY;
}

export type AutomationRefusal =
  | "account-disabled"
  | "eligibility-missing"
  | "eligibility-malformed"
  | "eligibility-contradictory"
  | "eligibility-expired"
  | "posture-unverified"
  | "posture-manual-only"
  | "posture-read-only"
  | "provider-undeclared"
  | "provider-unknown"
  | "platform-restricted"
  | "transport-undeclared"
  | "transport-restricted"
  | "provider-restriction-unacknowledged"
  | "operator-switch-off";

export type AutomationDecision =
  | { permitted: true }
  | { permitted: false; reason: AutomationRefusal; detail: string };

const deny = (reason: AutomationRefusal, detail: string): AutomationDecision => ({
  permitted: false,
  reason,
  detail,
});

const ALLOW: AutomationDecision = { permitted: true };

const POSTURES: readonly AutomationPosture[] = [
  "eligible",
  "manual-only",
  "read-only",
  "unverified",
];

/** A finite, non-negative epoch from an ISO string, or null if it is not one. */
function instant(value: string | null): number | null {
  if (value === null) return null;
  if (typeof value !== "string" || value.trim() === "") return null;
  const ms = Date.parse(value);
  return Number.isFinite(ms) ? ms : null;
}

/**
 * Is the record itself usable?
 *
 * Shape first, because a value that arrived from stored JSON can be anything.
 * A record that fails here is refused outright — it is never repaired, and it
 * never falls back to a usable default, because "this record is damaged" and
 * "this account is permitted" must not be able to produce the same outcome.
 */
export function eligibilityIssue(
  e: AutomationEligibility,
): { reason: AutomationRefusal; detail: string } | null {
  if (e === null || typeof e !== "object") {
    return { reason: "eligibility-malformed", detail: "The eligibility record is not an object." };
  }
  if (!POSTURES.includes(e.posture)) {
    return {
      reason: "eligibility-malformed",
      detail: `Unrecognised automation posture ${JSON.stringify(e.posture)}.`,
    };
  }
  if (typeof e.verified !== "boolean") {
    return { reason: "eligibility-malformed", detail: "The verified flag is not a boolean." };
  }
  if (!Array.isArray(e.acknowledgedRestrictions)) {
    return {
      reason: "eligibility-malformed",
      detail: "Acknowledged restrictions is not a list.",
    };
  }
  if (e.verifiedAt !== null && instant(e.verifiedAt) === null) {
    return { reason: "eligibility-malformed", detail: "The verification date is not a date." };
  }
  if (e.expiresAt !== null && instant(e.expiresAt) === null) {
    return { reason: "eligibility-malformed", detail: "The expiry date is not a date." };
  }

  /* --- contradictions: a record that is well formed but does not hold up --- */

  if (e.posture === "eligible" && !e.verified) {
    return {
      reason: "eligibility-contradictory",
      detail: "The posture is eligible but the record is not marked verified.",
    };
  }
  if (e.verified) {
    if (!e.verifiedBy || e.verifiedBy.trim() === "") {
      return {
        reason: "eligibility-contradictory",
        detail: "The record is marked verified but names nobody who verified it.",
      };
    }
    if (e.verifiedAt === null) {
      return {
        reason: "eligibility-contradictory",
        detail: "The record is marked verified but carries no verification date.",
      };
    }
    if (!e.evidenceRef || e.evidenceRef.trim() === "") {
      return {
        reason: "eligibility-contradictory",
        detail: "The record is marked verified but references no evidence.",
      };
    }
  }
  const verifiedMs = instant(e.verifiedAt);
  const expiresMs = instant(e.expiresAt);
  if (verifiedMs !== null && expiresMs !== null && expiresMs <= verifiedMs) {
    return {
      reason: "eligibility-contradictory",
      detail: "The record expires at or before it was verified.",
    };
  }
  return null;
}

/** Restrictions that still bind, because verification has not lifted them. */
export function pendingRestrictions(policy: ProviderPolicy): ProviderRestriction[] {
  return (policy.restrictions ?? []).filter(
    (r) => r.appliesWhileUnverified && r.confidence !== "verified",
  );
}

/**
 * Does the provider permit automation for this account, before the operator's
 * switch is even considered?
 *
 * Separate from the switch on purpose. The brief's instruction — *do not allow
 * an operator switch to override provider restrictions* — is only true if the
 * provider answer is computed without reference to the switch, which is what
 * this function is for.
 */
export function providerPermits(
  account: Pick<BrokerAccount, "providerId" | "platform" | "transport" | "automationEligibility">,
  providers: ProviderPolicy[],
): AutomationDecision {
  if (!account.providerId) {
    return deny(
      "provider-undeclared",
      "The account names no provider, so no provider policy can be checked.",
    );
  }
  const policy = providers.find((p) => p.id === account.providerId);
  if (!policy) {
    return deny(
      "provider-unknown",
      `No policy is registered for provider ${account.providerId}.`,
    );
  }

  /**
   * Transport governs where the provider distinguishes it; platform governs
   * otherwise.
   *
   * Not both. An Exness MT5 account reached over the REST API is a different
   * permission from the same account reached through a terminal, and the
   * platform policy cannot express that — it would refuse the REST path for
   * being MT5, which is true of the account and irrelevant to how it is
   * driven. So a provider that declares `transports` is answered by the
   * transport, and its platform entries describe the terminal path only.
   */
  if (policy.transports) {
    const transport = account.transport;
    if (!transport || transport === "none") {
      return deny(
        "transport-undeclared",
        `${policy.name} grants automation per execution transport, and this account names none.`,
      );
    }
    const declared = policy.transports[transport];
    if (!declared) {
      return deny(
        "transport-restricted",
        `${policy.name} declares no policy for the ${transport} transport.`,
      );
    }
    if (declared.automation !== "automation-capable") {
      return deny(
        "transport-restricted",
        `${policy.name} is treated as manual-only over ${transport}. ${declared.note}`,
      );
    }
  } else {
    const platform = policy.platforms?.[account.platform];
    if (!platform) {
      return deny(
        "platform-restricted",
        `${policy.name} declares no policy for ${account.platform}.`,
      );
    }
    if (platform.automation !== "automation-capable") {
      return deny(
        "platform-restricted",
        `${policy.name} is treated as manual-only on ${account.platform}. ${platform.note}`,
      );
    }
  }

  // A term that nobody has verified still binds. The operator lifts it for a
  // given account by acknowledging it, not by the desk assuming it is false.
  const acknowledged = new Set(eligibilityOf(account).acknowledgedRestrictions ?? []);
  const unmet = pendingRestrictions(policy).find((r) => !acknowledged.has(r.key));
  if (unmet) {
    return deny(
      "provider-restriction-unacknowledged",
      `${policy.name}: ${unmet.statement} (${unmet.confidence}; see ${unmet.sourceRef}) ` +
        "This restriction has not been acknowledged for this account.",
    );
  }

  return ALLOW;
}

/**
 * The whole question: may the desk automate this account right now?
 *
 * Order matters only for which reason is reported, since every gate must
 * pass. Provider restrictions are evaluated before the operator's switch so
 * that a restricted account reports the restriction rather than reporting
 * that a switch is off — the restriction is the fact the operator needs.
 */
export function automationPermitted(
  account: Pick<
    BrokerAccount,
    | "enabled"
    | "automationEnabled"
    | "automationEligibility"
    | "providerId"
    | "platform"
    | "transport"
  >,
  providers: ProviderPolicy[],
  now: number,
): AutomationDecision {
  if (!account.enabled) {
    return deny("account-disabled", "The account is disabled.");
  }

  if (!account.automationEligibility) {
    return deny(
      "eligibility-missing",
      "No automation eligibility has been recorded, so the account is manual-only.",
    );
  }

  const e = account.automationEligibility;
  const issue = eligibilityIssue(e);
  if (issue) return deny(issue.reason, issue.detail);

  const expiresMs = instant(e.expiresAt);
  if (expiresMs !== null && expiresMs <= now) {
    return deny(
      "eligibility-expired",
      `The recorded eligibility expired at ${e.expiresAt} and must be verified again.`,
    );
  }

  switch (e.posture) {
    case "unverified":
      return deny(
        "posture-unverified",
        "Automation eligibility has not been verified, so the account is manual-only.",
      );
    case "manual-only":
      return deny("posture-manual-only", "This account is recorded as manual-only.");
    case "read-only":
      return deny("posture-read-only", "This account is recorded as read-only.");
    case "eligible":
      break;
  }

  const provider = providerPermits(account, providers);
  if (!provider.permitted) return provider;

  if (!account.automationEnabled) {
    return deny(
      "operator-switch-off",
      "Automation is permitted for this account but the operator has not enabled it.",
    );
  }

  return ALLOW;
}

/** Short operator-facing summary of an account's automation posture. */
export function describeAutomation(decision: AutomationDecision): string {
  return decision.permitted
    ? "Automation permitted (simulated)."
    : `Automation not permitted — ${decision.detail}`;
}
