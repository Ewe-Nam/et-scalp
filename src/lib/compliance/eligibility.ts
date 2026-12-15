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
  RestrictionEvidence,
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
  | "account-unidentified"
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
  /** The operator has not even read the restriction. */
  | "restriction-unacknowledged"
  /** Read, but nobody checked it against anything. */
  | "restriction-unverified"
  /** Evidence exists but does not hold up. */
  | "restriction-evidence-malformed"
  /** Evidence held once and has gone stale. */
  | "restriction-evidence-expired"
  /** Evidence exists for this restriction, but for a different provider or account. */
  | "restriction-evidence-mismatched"
  /** Two or more records claim the same restriction for the same account. */
  | "restriction-evidence-ambiguous"
  /** The record was withdrawn. */
  | "restriction-evidence-invalidated"
  /** Nobody who could have recorded it is named as having done so. */
  | "restriction-evidence-unattributed"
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

/**
 * Restrictions that bind until this account's own evidence lifts them.
 *
 * `confidence` is deliberately absent from this test, and that is the whole
 * of Correction B. It used to read `r.confidence !== "verified"`, which
 * conflated two unrelated questions:
 *
 *   confidence — how reliable the *statement about the provider* is
 *   evidence   — whether *this account* has been checked against it
 *
 * A policy author marking a statement "verified" means only that the term is
 * well sourced; a well-sourced restriction is, if anything, the one most
 * worth enforcing. Under the old test it vanished from every account's
 * decision at once, with no account ever having been checked — a provider
 * registry edit silently granting automation across the desk.
 *
 * So confidence now governs display and nothing else. Only
 * `appliesWhileUnverified` — a policy-authoring choice about whether a
 * statement binds at all — can keep a restriction out of this list.
 */
export function pendingRestrictions(policy: ProviderPolicy): ProviderRestriction[] {
  return (policy.restrictions ?? []).filter((r) => r.appliesWhileUnverified);
}

/**
 * How one restriction stands for one account.
 *
 * Separated from the decision so the UI can show an operator what is
 * outstanding and what would settle it, and so each stage is testable on its
 * own. The ordering is the argument: acknowledgement first, because it is the
 * cheap act; evidence second, because it is the one that counts.
 */
export type RestrictionState =
  | { resolved: true; evidence: RestrictionEvidence }
  | { resolved: false; reason: AutomationRefusal; detail: string };

/**
 * What a piece of evidence has to be about.
 *
 * Derived from the account under decision, never from the evidence itself.
 * Checking a record against identifiers it supplied would be circular.
 */
export interface EvidenceSubject {
  /** `BrokerAccount.providerId`. */
  providerId: string;
  /** `BrokerAccount.id` — the desk's own identity for the account. */
  accountId: string;
  /** `BrokerAccount.accountId` — the broker's account number. */
  brokerAccountId: string;
  /**
   * The authenticated operator this desk belongs to.
   *
   * Null where the caller cannot establish one, which refuses every piece of
   * evidence. That is deliberate: an eligibility decision made without
   * knowing who is asking has nobody to attribute the verification to.
   */
  operatorId: string | null;
}

/** What the caller knows about who is asking. */
export interface EligibilityContext {
  operatorId: string | null;
}

/** Non-empty string, or not a string at all. */
const named = (v: unknown): v is string => typeof v === "string" && v.trim() !== "";

type Issue = { reason: AutomationRefusal; detail: string };

/**
 * Does this record even claim to be about the right thing?
 *
 * Identity before substance. A record with a perfect date, a real verifier
 * and a solid reference is still worthless if it was gathered for another
 * account, and checking its contents first would mean reporting the wrong
 * problem.
 */
function identityIssue(
  e: RestrictionEvidence,
  restriction: ProviderRestriction,
  subject: EvidenceSubject,
): Issue | null {
  const about = (what: string): Issue => ({
    reason: "restriction-evidence-malformed",
    detail: `Evidence for "${restriction.key}" ${what}.`,
  });
  const wrong = (field: string, got: string, want: string): Issue => ({
    reason: "restriction-evidence-mismatched",
    detail:
      `Evidence for "${restriction.key}" was recorded for ${field} ${JSON.stringify(got)}, ` +
      `but this decision is about ${JSON.stringify(want)}. Evidence does not transfer.`,
  });

  if (!named(e.providerId)) return about("names no provider");
  if (!named(e.accountId)) return about("names no account");
  if (!named(e.brokerAccountId)) return about("names no broker account number");

  if (e.providerId !== subject.providerId) {
    return wrong("provider", e.providerId, subject.providerId);
  }
  if (e.accountId !== subject.accountId) {
    return wrong("account", e.accountId, subject.accountId);
  }
  if (e.brokerAccountId !== subject.brokerAccountId) {
    return wrong("broker account", e.brokerAccountId, subject.brokerAccountId);
  }
  return null;
}

/** Is the record sound, current, attributed and still standing? */
function contentIssue(
  e: RestrictionEvidence,
  restriction: ProviderRestriction,
  subject: EvidenceSubject,
  now: number,
): Issue | null {
  const about = (what: string): Issue => ({
    reason: "restriction-evidence-malformed",
    detail:
      `Evidence for "${restriction.key}" ${what}. ` +
      `Required: ${restriction.evidenceRequirement}`,
  });

  // Withdrawn beats everything else, including a sound date and reference.
  if (e.invalidatedAt !== undefined && e.invalidatedAt !== null) {
    return {
      reason: "restriction-evidence-invalidated",
      detail:
        `Evidence for "${restriction.key}" was withdrawn at ${String(e.invalidatedAt)}` +
        (named(e.invalidatedBy) ? ` by ${e.invalidatedBy}` : "") +
        ". It must be checked again.",
    };
  }

  if (!named(e.evidenceRef)) return about("references nothing");

  // Attribution. The desk's command path is session-authenticated and
  // single-owner, so the operator who could have written this is known; a
  // record naming anyone else is not something this desk can vouch for.
  if (!named(e.verifiedBy)) return about("names nobody who checked it");
  if (subject.operatorId === null) {
    return {
      reason: "restriction-evidence-unattributed",
      detail:
        `Evidence for "${restriction.key}" cannot be attributed: the operator making ` +
        "this decision is not known, so there is nobody to check it against.",
    };
  }
  if (e.verifiedBy !== subject.operatorId) {
    return {
      reason: "restriction-evidence-unattributed",
      detail:
        `Evidence for "${restriction.key}" names ${JSON.stringify(e.verifiedBy)}, who is not ` +
        "this desk's operator. Only the operator who owns the desk can record evidence on it.",
    };
  }

  const verifiedMs = instant(e.verifiedAt);
  if (verifiedMs === null) return about("has no usable check date");
  if (verifiedMs > now) return about("was checked at a time that has not happened yet");

  if (e.recordedAt !== undefined && instant(e.recordedAt) === null) {
    return about("has no usable recorded date");
  }
  if (e.supersedes !== undefined && !named(e.supersedes)) {
    return about("claims to supersede something it does not name");
  }

  if (e.expiresAt !== undefined && e.expiresAt !== null) {
    const expiresMs = instant(e.expiresAt);
    if (expiresMs === null) return about("has no usable expiry");
    if (expiresMs <= verifiedMs) return about("expires at or before it was checked");
    if (expiresMs <= now) {
      return {
        reason: "restriction-evidence-expired",
        detail:
          `Evidence for "${restriction.key}" expired at ${e.expiresAt} and must be checked ` +
          `again. Required: ${restriction.evidenceRequirement}`,
      };
    }
  }
  return null;
}

export function restrictionState(
  restriction: ProviderRestriction,
  eligibility: Readonly<AutomationEligibility>,
  subject: EvidenceSubject,
  now: number,
): RestrictionState {
  const unresolved = (reason: AutomationRefusal, detail: string): RestrictionState => ({
    resolved: false,
    reason,
    detail,
  });

  const acknowledged = Array.isArray(eligibility.acknowledgedRestrictions)
    ? eligibility.acknowledgedRestrictions
    : [];
  if (!acknowledged.includes(restriction.key)) {
    return unresolved(
      "restriction-unacknowledged",
      `${restriction.statement} (${restriction.confidence}; see ${restriction.sourceRef}) ` +
        "This restriction has not been acknowledged for this account.",
    );
  }

  // Acknowledged is where Phase A1 stopped, and stopping there was the defect
  // 04C.1 corrected: it let an operator tick past a disputed term without
  // anybody having asked the provider anything.
  const records = eligibility.verifiedRestrictions;
  if (records !== undefined && !Array.isArray(records)) {
    return unresolved(
      "restriction-evidence-malformed",
      "The verified-restrictions list is not a list.",
    );
  }

  const candidates = (records ?? []).filter(
    (r): r is RestrictionEvidence =>
      r !== null && typeof r === "object" && !Array.isArray(r) && r.key === restriction.key,
  );
  if (candidates.length === 0) {
    return unresolved(
      "restriction-unverified",
      `"${restriction.key}" is acknowledged but not verified. ` +
        `Required: ${restriction.evidenceRequirement}`,
    );
  }

  const matching = candidates.filter((r) => identityIssue(r, restriction, subject) === null);
  if (matching.length === 0) {
    // Report why the first candidate failed rather than a bare "no evidence":
    // "recorded for another account" is actionable, "unverified" is not.
    const issue = identityIssue(candidates[0], restriction, subject)!;
    return unresolved(issue.reason, issue.detail);
  }
  if (matching.length > 1) {
    return unresolved(
      "restriction-evidence-ambiguous",
      `${matching.length} evidence records claim "${restriction.key}" for this account. ` +
        "Which one governs is undecidable, so none of them does.",
    );
  }

  const issue = contentIssue(matching[0], restriction, subject, now);
  if (issue) return unresolved(issue.reason, issue.detail);

  return { resolved: true, evidence: matching[0] };
}

/** Every pending restriction that is not settled, in policy order. */
export function unresolvedRestrictions(
  policy: ProviderPolicy,
  eligibility: Readonly<AutomationEligibility>,
  subject: EvidenceSubject,
  now: number,
): Array<{ restriction: ProviderRestriction; state: RestrictionState }> {
  return pendingRestrictions(policy)
    .map((restriction) => ({
      restriction,
      state: restrictionState(restriction, eligibility, subject, now),
    }))
    .filter((row) => !row.state.resolved);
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
  account: Pick<
    BrokerAccount,
    "id" | "accountId" | "providerId" | "platform" | "transport" | "automationEligibility"
  >,
  providers: ProviderPolicy[],
  now: number,
  context: EligibilityContext,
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

  // A term nobody has checked still binds. It is lifted for one account only
  // by evidence that someone checked it — never by the operator having read
  // it, and never by the desk assuming it is false.
  // Built from the account, not from the evidence. The identity a record has
  // to match is the one the desk holds, never the one the record asserts.
  const subject: EvidenceSubject = {
    providerId: account.providerId,
    accountId: account.id,
    brokerAccountId: account.accountId,
    operatorId: context.operatorId,
  };
  const outstanding = unresolvedRestrictions(policy, eligibilityOf(account), subject, now);
  if (outstanding.length > 0) {
    const first = outstanding[0];
    const state = first.state as { reason: AutomationRefusal; detail: string };
    return deny(state.reason, `${policy.name}: ${state.detail}`);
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
    | "id"
    | "accountId"
    | "enabled"
    | "automationEnabled"
    | "automationEligibility"
    | "providerId"
    | "platform"
    | "transport"
  >,
  providers: ProviderPolicy[],
  now: number,
  context: EligibilityContext,
): AutomationDecision {
  if (!account.enabled) {
    return deny("account-disabled", "The account is disabled.");
  }

  // An account the desk cannot name is one it cannot hold evidence about.
  if (typeof account.id !== "string" || account.id.trim() === "") {
    return deny("account-unidentified", "The account has no identifier.");
  }
  if (typeof account.accountId !== "string" || account.accountId.trim() === "") {
    return deny(
      "account-unidentified",
      "The account carries no broker account identifier, so evidence cannot be tied to it.",
    );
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

  const provider = providerPermits(account, providers, now, context);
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
