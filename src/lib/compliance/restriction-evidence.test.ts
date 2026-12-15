import { describe, expect, it } from "vitest";
import {
  automationPermitted,
  pendingRestrictions,
  providerPermits,
  restrictionState,
  unresolvedRestrictions,
  type EvidenceSubject,
} from "./eligibility";
import { SEED_PROVIDERS } from "./providers";
import type {
  AutomationEligibility,
  BrokerAccount,
  ProviderPolicy,
  RestrictionEvidence,
  RuleKey,
} from "../types";

/**
 * Evidence is about one restriction, at one provider, for one account.
 *
 * Three corrections are pinned here, each of which was a way for a permission
 * to arrive without anyone having earned it:
 *
 *   04C.1  Acknowledgement is not verification. Reading a disputed term is
 *          necessary and never sufficient.
 *   04C.2  Evidence is bound to a provider and an account. "FundedNext said
 *          yes" is not an answer about XM, and an answer about one account is
 *          not an answer about the one beside it.
 *   04C.2  Policy confidence is not account verification. How sure we are of
 *          a provider's terms says nothing about whether this account meets
 *          them — and a well-sourced restriction is the one most worth
 *          enforcing, not the one to drop.
 *
 * Every case below fails closed. There is no path through this file where a
 * missing, mismatched, stale, withdrawn, duplicated or unattributable record
 * produces a permit.
 */

const NOW = Date.UTC(2026, 11, 15, 12, 0, 0);
const HOUR = 3_600_000;

/**
 * The desk owner. The desk's command path is session-authenticated and
 * single-owner, so this is the only party who could have written anything
 * onto it.
 */
const OPERATOR = "user-operator-1";
const CTX = { operatorId: OPERATOR };

const ACCOUNT_ID = "acc-1";
const BROKER_ACCOUNT_ID = "12345678";

const policyFor = (id: string) => SEED_PROVIDERS.find((p) => p.id === id) as ProviderPolicy;
const keysFor = (id: string): RuleKey[] => pendingRestrictions(policyFor(id)).map((r) => r.key);
const firstOf = (providerId: string) => pendingRestrictions(policyFor(providerId))[0];

const evidence = (
  key: RuleKey,
  providerId: string,
  over: Partial<RestrictionEvidence> = {},
): RestrictionEvidence => ({
  key,
  providerId,
  accountId: ACCOUNT_ID,
  brokerAccountId: BROKER_ACCOUNT_ID,
  verifiedBy: OPERATOR,
  verifiedAt: new Date(NOW - 12 * HOUR).toISOString(),
  evidenceRef: `ticket-${key}`,
  expiresAt: null,
  ...over,
});

const eligibility = (over: Partial<AutomationEligibility> = {}): AutomationEligibility => ({
  posture: "eligible",
  verified: true,
  verifiedBy: OPERATOR,
  verifiedAt: new Date(NOW - 24 * HOUR).toISOString(),
  evidenceRef: "ticket-1234",
  expiresAt: null,
  acknowledgedRestrictions: [],
  verifiedRestrictions: [],
  ...over,
});

const account = (over: Partial<BrokerAccount> = {}): BrokerAccount => ({
  id: ACCOUNT_ID,
  kind: "broker",
  providerId: null,
  broker: "Test Broker",
  platform: "MT5",
  label: "Test Account",
  mode: "Paper",
  status: "Connected",
  server: "test-server",
  accountId: BROKER_ACCOUNT_ID,
  currency: "USD",
  balance: 10_000,
  equity: 10_000,
  freeMargin: 10_000,
  leverage: 500,
  symbolMap: [],
  enabled: true,
  automationEnabled: true,
  lastUpdate: new Date(NOW).toISOString(),
  ...over,
});

const subjectFor = (providerId: string, over: Partial<EvidenceSubject> = {}): EvidenceSubject => ({
  providerId,
  accountId: ACCOUNT_ID,
  brokerAccountId: BROKER_ACCOUNT_ID,
  operatorId: OPERATOR,
  ...over,
});

/** Acknowledged and verified for every pending restriction of a provider. */
const settledFor = (providerId: string, over: Partial<AutomationEligibility> = {}) =>
  eligibility({
    acknowledgedRestrictions: keysFor(providerId),
    verifiedRestrictions: keysFor(providerId).map((k) => evidence(k, providerId)),
    ...over,
  });

/* ========================= acknowledgement is not verification =========== */

describe("acknowledgement alone cannot lift a restriction", () => {
  const restriction = firstOf("fundednext");
  const ackOnly = () =>
    eligibility({ acknowledgedRestrictions: [restriction.key] });

  it("leaves the restriction unresolved", () => {
    expect(
      restrictionState(restriction, ackOnly(), subjectFor("fundednext"), NOW),
    ).toMatchObject({ resolved: false, reason: "restriction-unverified" });
  });

  it("tells the operator what would actually settle it", () => {
    const state = restrictionState(restriction, ackOnly(), subjectFor("fundednext"), NOW);
    expect(state.resolved === false && state.detail).toContain(restriction.evidenceRequirement);
  });

  it("refuses automation for an account that only acknowledged", () => {
    const acc = account({
      providerId: "fundednext",
      automationEligibility: eligibility({ acknowledgedRestrictions: keysFor("fundednext") }),
    });
    expect(automationPermitted(acc, SEED_PROVIDERS, NOW, CTX)).toMatchObject({
      permitted: false,
      reason: "restriction-unverified",
    });
  });
});

/* ========================= Correction A: provider binding ================ */

describe("evidence is bound to a provider", () => {
  it("refuses FundedNext evidence presented for an Exness account", () => {
    // Both providers carry an `account-eligibility-review` restriction, so the
    // key matches and only the provider binding stops it.
    const acc = account({
      providerId: "exness",
      transport: "exness-rest",
      automationEligibility: eligibility({
        acknowledgedRestrictions: keysFor("exness"),
        verifiedRestrictions: [
          evidence("account-eligibility-review", "fundednext"),
          evidence("paper-trading-only", "exness"),
        ],
      }),
    });
    expect(automationPermitted(acc, SEED_PROVIDERS, NOW, CTX)).toMatchObject({
      permitted: false,
      reason: "restriction-evidence-mismatched",
    });
  });

  it("says which provider the evidence was actually for", () => {
    const state = restrictionState(
      firstOf("exness"),
      eligibility({
        acknowledgedRestrictions: ["account-eligibility-review"],
        verifiedRestrictions: [evidence("account-eligibility-review", "fundednext")],
      }),
      subjectFor("exness"),
      NOW,
    );
    expect(state.resolved === false && state.detail).toContain("fundednext");
    expect(state.resolved === false && state.detail).toContain("does not transfer");
  });

  it("strands evidence when the account is moved to another provider", () => {
    // Correction A.3. The records were sound while this was a FundedNext
    // account; repointing it must not carry them across.
    const moved = account({
      providerId: "exness",
      transport: "exness-rest",
      automationEligibility: settledFor("fundednext"),
    });
    expect(automationPermitted(moved, SEED_PROVIDERS, NOW, CTX).permitted).toBe(false);
  });

  it("still permits the provider the evidence was gathered for", () => {
    const acc = account({
      providerId: "fundednext",
      automationEligibility: settledFor("fundednext"),
    });
    expect(automationPermitted(acc, SEED_PROVIDERS, NOW, CTX).permitted).toBe(true);
  });
});

/* ========================= Correction A: account binding ================= */

describe("evidence is bound to an account", () => {
  it("refuses evidence gathered for a different account at the same provider", () => {
    const acc = account({
      providerId: "fundednext",
      automationEligibility: eligibility({
        acknowledgedRestrictions: keysFor("fundednext"),
        verifiedRestrictions: keysFor("fundednext").map((k) =>
          evidence(k, "fundednext", { accountId: "acc-2" }),
        ),
      }),
    });
    expect(automationPermitted(acc, SEED_PROVIDERS, NOW, CTX)).toMatchObject({
      permitted: false,
      reason: "restriction-evidence-mismatched",
    });
  });

  it("refuses when the broker account number has changed underneath it", () => {
    // Correction A.4. Same desk record, repointed at a different account at
    // the broker. Programme, size and add-ons are per account, so the old
    // answer is not an answer about this one.
    const acc = account({
      providerId: "fundednext",
      accountId: "87654321",
      automationEligibility: settledFor("fundednext"),
    });
    expect(automationPermitted(acc, SEED_PROVIDERS, NOW, CTX)).toMatchObject({
      permitted: false,
      reason: "restriction-evidence-mismatched",
    });
  });

  it("refuses when the desk's own account id has changed", () => {
    const acc = account({
      id: "acc-renamed",
      providerId: "fundednext",
      automationEligibility: settledFor("fundednext"),
    });
    expect(automationPermitted(acc, SEED_PROVIDERS, NOW, CTX)).toMatchObject({
      permitted: false,
      reason: "restriction-evidence-mismatched",
    });
  });
});

/* ========================= Correction A: malformed identity ============== */

describe("evidence with missing or malformed identity fails closed", () => {
  const key = firstOf("fundednext").key;
  const withRecord = (over: Partial<RestrictionEvidence>) =>
    restrictionState(
      firstOf("fundednext"),
      eligibility({
        acknowledgedRestrictions: [key],
        verifiedRestrictions: [evidence(key, "fundednext", over)],
      }),
      subjectFor("fundednext"),
      NOW,
    );

  it("rejects a record naming no provider", () => {
    expect(withRecord({ providerId: "" })).toMatchObject({
      reason: "restriction-evidence-malformed",
    });
    expect(withRecord({ providerId: undefined as unknown as string })).toMatchObject({
      reason: "restriction-evidence-malformed",
    });
  });

  it("rejects a record naming no account", () => {
    expect(withRecord({ accountId: "   " })).toMatchObject({
      reason: "restriction-evidence-malformed",
    });
  });

  it("rejects a record naming no broker account number", () => {
    expect(withRecord({ brokerAccountId: "" })).toMatchObject({
      reason: "restriction-evidence-malformed",
    });
  });

  it("treats a legacy unbound record as unverified, never as valid", () => {
    // Correction A's closing clause. A record written before binding existed
    // must not be silently upgraded into a valid one.
    const legacy = {
      key,
      verifiedBy: OPERATOR,
      verifiedAt: new Date(NOW - HOUR).toISOString(),
      evidenceRef: "ticket-legacy",
      expiresAt: null,
    } as unknown as RestrictionEvidence;
    expect(
      restrictionState(
        firstOf("fundednext"),
        eligibility({ acknowledgedRestrictions: [key], verifiedRestrictions: [legacy] }),
        subjectFor("fundednext"),
        NOW,
      ).resolved,
    ).toBe(false);
  });
});

/* ========================= Correction A: wrong restriction =============== */

describe("evidence satisfies only the restriction it names", () => {
  it("does not let one restriction's evidence settle another", () => {
    const keys = keysFor("fundednext");
    const e = eligibility({
      acknowledgedRestrictions: keys,
      verifiedRestrictions: [evidence(keys[0], "fundednext")],
    });
    const states = pendingRestrictions(policyFor("fundednext")).map((r) =>
      restrictionState(r, e, subjectFor("fundednext"), NOW),
    );
    expect(states[0].resolved).toBe(true);
    expect(states[1].resolved).toBe(false);
    expect(states[2].resolved).toBe(false);
  });

  it("leaves nothing unresolved once every restriction has its own evidence", () => {
    expect(
      unresolvedRestrictions(
        policyFor("fundednext"),
        settledFor("fundednext"),
        subjectFor("fundednext"),
        NOW,
      ),
    ).toHaveLength(0);
  });
});

/* ========================= Correction A: duplicates ====================== */

describe("duplicated or contradictory evidence resolves nothing", () => {
  const key = firstOf("fundednext").key;
  const stateWith = (records: RestrictionEvidence[]) =>
    restrictionState(
      firstOf("fundednext"),
      eligibility({ acknowledgedRestrictions: [key], verifiedRestrictions: records }),
      subjectFor("fundednext"),
      NOW,
    );

  it("refuses two records claiming the same restriction for the same account", () => {
    expect(
      stateWith([
        evidence(key, "fundednext", { evidenceRef: "ticket-a" }),
        evidence(key, "fundednext", { evidenceRef: "ticket-b" }),
      ]),
    ).toMatchObject({ reason: "restriction-evidence-ambiguous" });
  });

  it("refuses contradictory records even when one of them is sound", () => {
    expect(
      stateWith([
        evidence(key, "fundednext"),
        evidence(key, "fundednext", { expiresAt: new Date(NOW - 1).toISOString() }),
      ]),
    ).toMatchObject({ reason: "restriction-evidence-ambiguous" });
  });

  it("is not confused by a duplicate belonging to another account", () => {
    // Only one record matches this account, so nothing is ambiguous.
    expect(
      stateWith([evidence(key, "fundednext", { accountId: "acc-2" }), evidence(key, "fundednext")])
        .resolved,
    ).toBe(true);
  });
});

/* ========================= Correction A: withdrawal and expiry =========== */

describe("withdrawn and stale evidence fail closed", () => {
  const key = firstOf("fundednext").key;
  const withRecord = (over: Partial<RestrictionEvidence>) =>
    restrictionState(
      firstOf("fundednext"),
      eligibility({
        acknowledgedRestrictions: [key],
        verifiedRestrictions: [evidence(key, "fundednext", over)],
      }),
      subjectFor("fundednext"),
      NOW,
    );

  it("refuses a withdrawn record", () => {
    expect(
      withRecord({ invalidatedAt: new Date(NOW - HOUR).toISOString(), invalidatedBy: OPERATOR }),
    ).toMatchObject({ reason: "restriction-evidence-invalidated" });
  });

  it("refuses a withdrawn record even when everything else is sound", () => {
    expect(
      withRecord({
        invalidatedAt: new Date(NOW - HOUR).toISOString(),
        expiresAt: new Date(NOW + HOUR).toISOString(),
      }).resolved,
    ).toBe(false);
  });

  it("refuses expired evidence", () => {
    expect(withRecord({ expiresAt: new Date(NOW - 1).toISOString() })).toMatchObject({
      reason: "restriction-evidence-expired",
    });
  });

  it("refuses evidence expiring exactly now", () => {
    expect(withRecord({ expiresAt: new Date(NOW).toISOString() })).toMatchObject({
      reason: "restriction-evidence-expired",
    });
  });

  it("accepts a future expiry", () => {
    expect(withRecord({ expiresAt: new Date(NOW + HOUR).toISOString() }).resolved).toBe(true);
  });

  it("refuses an expiry at or before the check date", () => {
    expect(
      withRecord({
        verifiedAt: new Date(NOW - HOUR).toISOString(),
        expiresAt: new Date(NOW - 2 * HOUR).toISOString(),
      }),
    ).toMatchObject({ reason: "restriction-evidence-malformed" });
  });

  it("refuses a check date in the future", () => {
    expect(withRecord({ verifiedAt: new Date(NOW + HOUR).toISOString() })).toMatchObject({
      reason: "restriction-evidence-malformed",
    });
  });

  it("refuses an unusable recorded date", () => {
    expect(withRecord({ recordedAt: "last Tuesday" })).toMatchObject({
      reason: "restriction-evidence-malformed",
    });
  });

  it("refuses a supersedes claim that names nothing", () => {
    expect(withRecord({ supersedes: "   " })).toMatchObject({
      reason: "restriction-evidence-malformed",
    });
  });

  it("accepts a sound audit trail", () => {
    expect(
      withRecord({
        recordedAt: new Date(NOW - 11 * HOUR).toISOString(),
        supersedes: "ticket-older",
      }).resolved,
    ).toBe(true);
  });
});

/* ========================= Correction C: verifier identity =============== */

describe("evidence must be attributable to the desk's operator", () => {
  const key = firstOf("fundednext").key;
  const stateWith = (over: Partial<RestrictionEvidence>, subject = subjectFor("fundednext")) =>
    restrictionState(
      firstOf("fundednext"),
      eligibility({
        acknowledgedRestrictions: [key],
        verifiedRestrictions: [evidence(key, "fundednext", over)],
      }),
      subject,
      NOW,
    );

  it("refuses a record naming nobody", () => {
    expect(stateWith({ verifiedBy: "  " })).toMatchObject({
      reason: "restriction-evidence-malformed",
    });
  });

  it("refuses a record naming someone who is not this desk's operator", () => {
    expect(stateWith({ verifiedBy: "compliance-team" })).toMatchObject({
      reason: "restriction-evidence-unattributed",
    });
  });

  it("refuses every record when the operator cannot be established", () => {
    // Fail closed: a decision made without knowing who is asking has nobody
    // to attribute the verification to.
    expect(stateWith({}, subjectFor("fundednext", { operatorId: null }))).toMatchObject({
      reason: "restriction-evidence-unattributed",
    });
  });

  it("refuses automation outright when the caller supplies no operator", () => {
    const acc = account({
      providerId: "fundednext",
      automationEligibility: settledFor("fundednext"),
    });
    expect(automationPermitted(acc, SEED_PROVIDERS, NOW, { operatorId: null })).toMatchObject({
      permitted: false,
      reason: "restriction-evidence-unattributed",
    });
  });

  it("accepts a record naming the desk's own operator", () => {
    expect(stateWith({ verifiedBy: OPERATOR }).resolved).toBe(true);
  });
});

/* ========================= Correction B: confidence vs verification ====== */

describe("policy confidence is not account verification", () => {
  const withConfidence = (
    confidence: "verified" | "reported" | "disputed",
  ): ProviderPolicy => ({
    ...policyFor("fundednext"),
    restrictions: (policyFor("fundednext").restrictions ?? []).map((r) => ({ ...r, confidence })),
  });

  it("keeps every restriction pending whatever the confidence", () => {
    (["verified", "reported", "disputed"] as const).forEach((confidence) => {
      expect(pendingRestrictions(withConfidence(confidence)), confidence).toHaveLength(3);
    });
  });

  it("refuses an unverified account no matter how well sourced the policy is", () => {
    const acc = account({
      providerId: "fundednext",
      automationEligibility: eligibility({ acknowledgedRestrictions: keysFor("fundednext") }),
    });
    expect(providerPermits(acc, [withConfidence("verified")], NOW, CTX)).toMatchObject({
      permitted: false,
      reason: "restriction-unverified",
    });
  });

  it("gives the same decision for a verified and a disputed policy", () => {
    const acc = account({
      providerId: "fundednext",
      automationEligibility: eligibility({ acknowledgedRestrictions: keysFor("fundednext") }),
    });
    expect(providerPermits(acc, [withConfidence("verified")], NOW, CTX)).toEqual(
      providerPermits(acc, [withConfidence("disputed")], NOW, CTX),
    );
  });

  it("does not let a registry edit grant automation across accounts", () => {
    // The shape of the old defect: flipping confidence in the provider
    // registry lifted the restriction for every account at once.
    ["acc-1", "acc-2", "acc-3"].forEach((id) => {
      const acc = account({
        id,
        providerId: "fundednext",
        automationEligibility: eligibility({ acknowledgedRestrictions: keysFor("fundednext") }),
      });
      expect(providerPermits(acc, [withConfidence("verified")], NOW, CTX).permitted, id).toBe(
        false,
      );
    });
  });
});

/* ========================= provider-specific posture ===================== */

describe("FundedNext stays restrictive until each requirement is verified", () => {
  it("keeps all three restrictions pending", () => {
    expect(keysFor("fundednext")).toHaveLength(3);
  });

  it("still blocks with two of three verified", () => {
    const keys = keysFor("fundednext");
    const acc = account({
      providerId: "fundednext",
      automationEligibility: eligibility({
        acknowledgedRestrictions: keys,
        verifiedRestrictions: [evidence(keys[0], "fundednext"), evidence(keys[1], "fundednext")],
      }),
    });
    expect(automationPermitted(acc, SEED_PROVIDERS, NOW, CTX).permitted).toBe(false);
  });

  it("does not infer permission from account size", () => {
    const acc = account({
      providerId: "fundednext",
      balance: 6_000,
      equity: 6_000,
      automationEligibility: eligibility({ acknowledgedRestrictions: keysFor("fundednext") }),
    });
    expect(automationPermitted(acc, SEED_PROVIDERS, NOW, CTX).permitted).toBe(false);
  });

  it("does not infer permission from the operator's switch", () => {
    const acc = account({
      providerId: "fundednext",
      automationEnabled: true,
      automationEligibility: eligibility({ acknowledgedRestrictions: keysFor("fundednext") }),
    });
    expect(automationPermitted(acc, SEED_PROVIDERS, NOW, CTX).permitted).toBe(false);
  });
});

describe("Exness: provider REST capability is not account eligibility", () => {
  it("marks the REST transport automation-capable at provider level", () => {
    expect(policyFor("exness").transports?.["exness-rest"]?.automation).toBe("automation-capable");
  });

  it("still refuses an individual account with no evidence", () => {
    const acc = account({
      providerId: "exness",
      transport: "exness-rest",
      automationEligibility: eligibility({ acknowledgedRestrictions: keysFor("exness") }),
    });
    expect(automationPermitted(acc, SEED_PROVIDERS, NOW, CTX)).toMatchObject({
      permitted: false,
      reason: "restriction-unverified",
    });
  });

  it("keeps the demo-environment question separate from API permission", () => {
    expect(keysFor("exness")).toContain("paper-trading-only");
    expect(keysFor("exness")).toContain("account-eligibility-review");

    const acc = account({
      providerId: "exness",
      transport: "exness-rest",
      automationEligibility: eligibility({
        acknowledgedRestrictions: keysFor("exness"),
        verifiedRestrictions: [evidence("account-eligibility-review", "exness")],
      }),
    });
    expect(automationPermitted(acc, SEED_PROVIDERS, NOW, CTX).permitted).toBe(false);
  });

  it("keeps the MT5 terminal policy separate from REST", () => {
    const acc = account({
      providerId: "exness",
      transport: "mt5-terminal",
      automationEligibility: settledFor("exness"),
    });
    expect(automationPermitted(acc, SEED_PROVIDERS, NOW, CTX)).toMatchObject({
      permitted: false,
      reason: "transport-restricted",
    });
  });

  it("permits REST only with both restrictions verified", () => {
    const acc = account({
      providerId: "exness",
      transport: "exness-rest",
      automationEligibility: settledFor("exness"),
    });
    expect(automationPermitted(acc, SEED_PROVIDERS, NOW, CTX).permitted).toBe(true);
  });
});

describe("XM remains manual-only whatever is recorded", () => {
  const fullyDocumented = () =>
    account({
      providerId: "xm",
      automationEnabled: true,
      automationEligibility: settledFor("xm"),
    });

  it("refuses on every supported platform", () => {
    (["MT4", "MT5", "cTrader", "Match-Trader"] as const).forEach((platform) => {
      expect(
        automationPermitted({ ...fullyDocumented(), platform }, SEED_PROVIDERS, NOW, CTX),
        platform,
      ).toMatchObject({ permitted: false, reason: "platform-restricted" });
    });
  });

  it("cannot be bypassed by naming a transport", () => {
    expect(
      automationPermitted(
        { ...fullyDocumented(), transport: "exness-rest" },
        SEED_PROVIDERS,
        NOW,
        CTX,
      ),
    ).toMatchObject({ permitted: false, reason: "platform-restricted" });
  });

  it("records that consent does not change the platform policy", () => {
    expect(firstOf("xm").evidenceRequirement).toMatch(/manual-only/i);
  });
});

/* ========================= unidentifiable things ========================= */

describe("unknown and unidentifiable things fail closed", () => {
  it("refuses an unknown provider", () => {
    const acc = account({ providerId: "not-a-provider", automationEligibility: eligibility() });
    expect(automationPermitted(acc, SEED_PROVIDERS, NOW, CTX)).toMatchObject({
      permitted: false,
      reason: "provider-unknown",
    });
  });

  it("refuses an account with no broker identifier", () => {
    const acc = account({
      accountId: "   ",
      providerId: "exness",
      transport: "exness-rest",
      automationEligibility: settledFor("exness"),
    });
    expect(automationPermitted(acc, SEED_PROVIDERS, NOW, CTX)).toMatchObject({
      permitted: false,
      reason: "account-unidentified",
    });
  });

  it("refuses an account with no internal id", () => {
    const acc = account({
      id: "",
      providerId: "exness",
      transport: "exness-rest",
      automationEligibility: settledFor("exness"),
    });
    expect(automationPermitted(acc, SEED_PROVIDERS, NOW, CTX)).toMatchObject({
      permitted: false,
      reason: "account-unidentified",
    });
  });
});
