import { describe, expect, it } from "vitest";
import {
  automationPermitted,
  eligibilityIssue,
  eligibilityOf,
  pendingRestrictions,
  providerPermits,
  UNVERIFIED_ELIGIBILITY,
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
 * The permission gate, pinned.
 *
 * `automationEnabled` has always been the operator's switch, and until Phase
 * A1 it was also, by accident, the only thing standing between a strategy and
 * an account. These tests exist to keep permission and preference apart: every
 * way a record can be absent, damaged, self-contradictory, expired or
 * overruled by the provider has to refuse, and refuse with its own reason.
 *
 * The case worth reading first is "an operator switch cannot override a
 * provider restriction", because that is the one a well-meaning change would
 * break.
 */

const NOW = Date.UTC(2026, 11, 15, 12, 0, 0);
const HOUR = 3_600_000;

const account = (over: Partial<BrokerAccount> = {}): BrokerAccount => ({
  id: "acc-1",
  kind: "broker",
  providerId: null,
  broker: "Test Broker",
  platform: "MT5",
  label: "Test Account",
  mode: "Paper",
  status: "Connected",
  server: "test-server",
  accountId: "0000",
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

/** A complete, internally consistent, verified eligibility. */
const verified = (over: Partial<AutomationEligibility> = {}): AutomationEligibility => ({
  posture: "eligible",
  verified: true,
  verifiedBy: "operator",
  verifiedAt: new Date(NOW - 24 * HOUR).toISOString(),
  evidenceRef: "ticket-1234",
  expiresAt: null,
  acknowledgedRestrictions: [],
  ...over,
});

/** Every restriction a provider currently has pending, acknowledged. */
const acknowledgeAll = (providerId: string): RuleKey[] => {
  const policy = SEED_PROVIDERS.find((p) => p.id === providerId);
  return pendingRestrictions(policy as ProviderPolicy).map((r) => r.key);
};

/** The desk owner. Evidence must name this operator and no other. */
const OPERATOR = "user-operator-1";
const CTX = { operatorId: OPERATOR };

/**
 * Sound evidence for every pending restriction a provider has, bound to the
 * default fixture account.
 */
const evidenceAll = (
  providerId: string,
  bind: { accountId?: string; brokerAccountId?: string } = {},
): RestrictionEvidence[] =>
  acknowledgeAll(providerId).map((key) => ({
    key,
    providerId,
    accountId: bind.accountId ?? "acc-1",
    brokerAccountId: bind.brokerAccountId ?? "0000",
    verifiedBy: OPERATOR,
    verifiedAt: new Date(NOW - 12 * HOUR).toISOString(),
    evidenceRef: `ticket-${key}`,
    expiresAt: null,
  }));

/**
 * An account that has done everything: acknowledged and verified the lot.
 *
 * Used by the cases that expect a permit, so that any case which does NOT use
 * it is visibly short of something.
 */
const settled = (providerId: string) =>
  verified({
    acknowledgedRestrictions: acknowledgeAll(providerId),
    verifiedRestrictions: evidenceAll(providerId),
  });

describe("an account with no eligibility recorded", () => {
  it("reads as unverified rather than as a blank", () => {
    expect(eligibilityOf(account()).posture).toBe("unverified");
  });

  it("is refused, and says the record is missing", () => {
    const d = automationPermitted(account(), SEED_PROVIDERS, NOW, CTX);
    expect(d.permitted).toBe(false);
    expect(d).toMatchObject({ reason: "eligibility-missing" });
  });

  it("is refused even with the operator's switch on", () => {
    // The switch is on in the default fixture. That is the point.
    expect(automationPermitted(account({ automationEnabled: true }), SEED_PROVIDERS, NOW, CTX).permitted)
      .toBe(false);
  });

  it("hands out a default that cannot be mutated into a permission", () => {
    expect(Object.isFrozen(UNVERIFIED_ELIGIBILITY)).toBe(true);
    expect(() => {
      (UNVERIFIED_ELIGIBILITY as AutomationEligibility).posture = "eligible";
    }).toThrow();
    expect(UNVERIFIED_ELIGIBILITY.posture).toBe("unverified");
  });
});

describe("the posture decides, and only one value permits", () => {
  const cases: Array<[AutomationEligibility["posture"], string]> = [
    ["unverified", "posture-unverified"],
    ["manual-only", "posture-manual-only"],
    ["read-only", "posture-read-only"],
  ];

  cases.forEach(([posture, reason]) => {
    it(`refuses ${posture} with ${reason}`, () => {
      const acc = account({
        providerId: "fundednext",
        automationEligibility: verified({ posture, verified: false }),
      });
      expect(automationPermitted(acc, SEED_PROVIDERS, NOW, CTX)).toMatchObject({
        permitted: false,
        reason,
      });
    });
  });
});

describe("a damaged record is refused, never repaired", () => {
  const malformed: Array<[string, Partial<AutomationEligibility>]> = [
    ["an unrecognised posture", { posture: "approved" as AutomationEligibility["posture"] }],
    ["a non-boolean verified flag", { verified: "yes" as unknown as boolean }],
    ["a non-list of acknowledgements", { acknowledgedRestrictions: "all" as unknown as RuleKey[] }],
    ["a verification date that is not a date", { verifiedAt: "last Tuesday" }],
    ["an expiry that is not a date", { expiresAt: "soon" }],
  ];

  malformed.forEach(([what, patch]) => {
    it(`refuses ${what}`, () => {
      const e = verified(patch);
      expect(eligibilityIssue(e)).toMatchObject({ reason: "eligibility-malformed" });
      expect(
        automationPermitted(
          account({ providerId: "fundednext", automationEligibility: e }),
          SEED_PROVIDERS,
          NOW,
          CTX,
        ),
      ).toMatchObject({ permitted: false, reason: "eligibility-malformed" });
    });
  });

  it("refuses a record that is not an object at all", () => {
    expect(eligibilityIssue(null as unknown as AutomationEligibility)).toMatchObject({
      reason: "eligibility-malformed",
    });
  });
});

describe("a record that contradicts itself is refused", () => {
  const contradictions: Array<[string, Partial<AutomationEligibility>]> = [
    ["eligible but not marked verified", { verified: false }],
    ["verified but naming nobody", { verifiedBy: null }],
    ["verified but naming nobody, with whitespace", { verifiedBy: "   " }],
    ["verified with no date", { verifiedAt: null }],
    ["verified with no evidence", { evidenceRef: "" }],
    ["verified with whitespace for evidence", { evidenceRef: "  " }],
  ];

  contradictions.forEach(([what, patch]) => {
    it(`refuses one that is ${what}`, () => {
      expect(eligibilityIssue(verified(patch))).toMatchObject({
        reason: "eligibility-contradictory",
      });
    });
  });

  it("refuses one that expires before it was verified", () => {
    const e = verified({
      verifiedAt: new Date(NOW).toISOString(),
      expiresAt: new Date(NOW - HOUR).toISOString(),
    });
    expect(eligibilityIssue(e)).toMatchObject({ reason: "eligibility-contradictory" });
  });
});

describe("expiry", () => {
  const exness = (expiresAt: string | null) =>
    account({
      providerId: "exness",
      transport: "exness-rest",
      automationEligibility: verified({
        expiresAt,
        acknowledgedRestrictions: acknowledgeAll("exness"),
        verifiedRestrictions: evidenceAll("exness"),
      }),
    });

  it("refuses a record whose expiry has passed", () => {
    expect(
      automationPermitted(exness(new Date(NOW - 1).toISOString()), SEED_PROVIDERS, NOW, CTX),
    ).toMatchObject({ permitted: false, reason: "eligibility-expired" });
  });

  it("refuses one expiring exactly now — the boundary does not favour the desk", () => {
    expect(
      automationPermitted(exness(new Date(NOW).toISOString()), SEED_PROVIDERS, NOW, CTX),
    ).toMatchObject({ permitted: false, reason: "eligibility-expired" });
  });

  it("permits one that has not expired yet", () => {
    expect(
      automationPermitted(exness(new Date(NOW + HOUR).toISOString()), SEED_PROVIDERS, NOW, CTX).permitted,
    ).toBe(true);
  });

  it("permits one with no expiry at all", () => {
    expect(automationPermitted(exness(null), SEED_PROVIDERS, NOW, CTX).permitted).toBe(true);
  });
});

describe("the provider is consulted before the operator's switch", () => {
  it("an operator switch cannot override a provider restriction", () => {
    // XM is manual-only on every platform. The operator has done everything
    // on their side: verified eligibility, posture eligible, switch on. The
    // provider still refuses, and the reason names the provider rather than
    // the switch.
    const acc = account({
      providerId: "xm",
      platform: "MT5",
      automationEnabled: true,
      automationEligibility: settled("xm"),
    });
    expect(automationPermitted(acc, SEED_PROVIDERS, NOW, CTX)).toMatchObject({
      permitted: false,
      reason: "platform-restricted",
    });
  });

  it("reports the switch only once the provider has already allowed it", () => {
    const acc = account({
      providerId: "exness",
      transport: "exness-rest",
      automationEnabled: false,
      automationEligibility: settled("exness"),
    });
    expect(automationPermitted(acc, SEED_PROVIDERS, NOW, CTX)).toMatchObject({
      permitted: false,
      reason: "operator-switch-off",
    });
  });
});

describe("unknown and undeclared providers fail closed", () => {
  it("refuses an account naming no provider", () => {
    expect(
      providerPermits(account({ providerId: null, automationEligibility: verified() }), SEED_PROVIDERS, NOW, CTX),
    ).toMatchObject({ permitted: false, reason: "provider-undeclared" });
  });

  it("refuses an account naming a provider with no policy", () => {
    expect(
      providerPermits(
        account({ providerId: "not-a-provider", automationEligibility: verified() }),
        SEED_PROVIDERS,
        NOW,
        CTX,
      ),
    ).toMatchObject({ permitted: false, reason: "provider-unknown" });
  });

  it("refuses when the registry is empty, rather than treating it as unrestricted", () => {
    expect(
      providerPermits(account({ providerId: "exness", automationEligibility: verified() }), [], NOW, CTX),
    ).toMatchObject({ permitted: false, reason: "provider-unknown" });
  });
});

describe("transports, where a provider distinguishes them", () => {
  const exness = (over: Partial<BrokerAccount>) =>
    account({
      providerId: "exness",
      automationEligibility: settled("exness"),
      ...over,
    });

  it("refuses an Exness account that names no transport", () => {
    expect(providerPermits(exness({ transport: undefined }), SEED_PROVIDERS, NOW, CTX)).toMatchObject({
      permitted: false,
      reason: "transport-undeclared",
    });
  });

  it("refuses one whose transport is none", () => {
    expect(providerPermits(exness({ transport: "none" }), SEED_PROVIDERS, NOW, CTX)).toMatchObject({
      permitted: false,
      reason: "transport-undeclared",
    });
  });

  it("refuses the MT5 terminal, which this build does not drive", () => {
    expect(providerPermits(exness({ transport: "mt5-terminal" }), SEED_PROVIDERS, NOW, CTX)).toMatchObject({
      permitted: false,
      reason: "transport-restricted",
    });
  });

  it("permits the REST transport", () => {
    expect(providerPermits(exness({ transport: "exness-rest" }), SEED_PROVIDERS, NOW, CTX).permitted).toBe(
      true,
    );
  });

  it("ignores transports for a provider that declares none", () => {
    const fn = account({
      providerId: "fundednext",
      platform: "MT5",
      transport: undefined,
      automationEligibility: settled("fundednext"),
    });
    expect(providerPermits(fn, SEED_PROVIDERS, NOW, CTX).permitted).toBe(true);
  });
});

describe("restrictions pending verification still bind", () => {
  it("refuses a FundedNext account that has acknowledged none of them", () => {
    const acc = account({
      providerId: "fundednext",
      platform: "MT5",
      automationEligibility: verified({ acknowledgedRestrictions: [] }),
    });
    expect(automationPermitted(acc, SEED_PROVIDERS, NOW, CTX)).toMatchObject({
      permitted: false,
      reason: "restriction-unacknowledged",
    });
  });

  it("refuses one that has acknowledged only some of them", () => {
    const all = acknowledgeAll("fundednext");
    expect(all.length).toBeGreaterThan(1);
    const acc = account({
      providerId: "fundednext",
      platform: "MT5",
      // All but the FIRST, so the first is genuinely unacknowledged. Slicing
      // the other way would leave the first acknowledged-but-unverified, a
      // different refusal tested in its own right below.
      automationEligibility: verified({ acknowledgedRestrictions: all.slice(1) }),
    });
    expect(automationPermitted(acc, SEED_PROVIDERS, NOW, CTX)).toMatchObject({
      permitted: false,
      reason: "restriction-unacknowledged",
    });
  });

  it("permits one that has acknowledged AND verified all of them", () => {
    const acc = account({
      providerId: "fundednext",
      platform: "MT5",
      automationEligibility: settled("fundednext"),
    });
    expect(automationPermitted(acc, SEED_PROVIDERS, NOW, CTX).permitted).toBe(true);
  });

  it("keeps a restriction pending even when the policy statement is verified", () => {
    const policy: ProviderPolicy = {
      ...(SEED_PROVIDERS.find((p) => p.id === "fundednext") as ProviderPolicy),
      restrictions: [
        {
          key: "ea-addon-confirmed",
          statement: "Confirmed in writing.",
          confidence: "verified",
          sourceRef: "ticket-99",
          evidenceRequirement: "Already confirmed in writing.",
          appliesWhileUnverified: true,
        },
      ],
    };
    // Correction B. `confidence` describes how sure we are of the PROVIDER'S
    // TERMS, not whether this account satisfies them. A well-sourced
    // restriction is the one most worth enforcing; under the old rule it
    // dropped out of every account's decision at once.
    expect(pendingRestrictions(policy)).toHaveLength(1);
    expect(pendingRestrictions(policy)[0].key).toBe("ea-addon-confirmed");
  });
});

describe("a disabled account never reaches the eligibility question", () => {
  it("refuses with account-disabled", () => {
    const acc = account({
      enabled: false,
      providerId: "exness",
      transport: "exness-rest",
      automationEligibility: settled("exness"),
    });
    expect(automationPermitted(acc, SEED_PROVIDERS, NOW, CTX)).toMatchObject({
      permitted: false,
      reason: "account-disabled",
    });
  });
});
