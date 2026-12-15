import { describe, expect, it } from "vitest";
import {
  automationPermitted,
  pendingRestrictions,
  restrictionState,
  unresolvedRestrictions,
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
 * Acknowledgement is not verification.
 *
 * Phase A1 let a provider restriction fall away as soon as its key appeared in
 * `acknowledgedRestrictions`. That made the restriction a checkbox: an
 * operator could tick past a disputed FundedNext term without anyone ever
 * asking FundedNext anything, and the desk would then treat the account as
 * permitted. The whole point of recording a disputed term is that somebody has
 * to go and settle it.
 *
 * So there are three distinct states, and these tests keep them distinct:
 *
 *   acknowledged  — somebody read it
 *   verified      — somebody checked it against something real
 *   eligible      — this account, on this transport, has both
 *
 * Reading is necessary. Only checking lifts anything.
 */

const NOW = Date.UTC(2026, 11, 15, 12, 0, 0);
const HOUR = 3_600_000;

const policyFor = (id: string) => SEED_PROVIDERS.find((p) => p.id === id) as ProviderPolicy;
const keysFor = (id: string): RuleKey[] => pendingRestrictions(policyFor(id)).map((r) => r.key);

const evidence = (key: RuleKey, over: Partial<RestrictionEvidence> = {}): RestrictionEvidence => ({
  key,
  verifiedBy: "operator",
  verifiedAt: new Date(NOW - 12 * HOUR).toISOString(),
  evidenceRef: `ticket-${key}`,
  expiresAt: null,
  ...over,
});

const eligibility = (over: Partial<AutomationEligibility> = {}): AutomationEligibility => ({
  posture: "eligible",
  verified: true,
  verifiedBy: "operator",
  verifiedAt: new Date(NOW - 24 * HOUR).toISOString(),
  evidenceRef: "ticket-1234",
  expiresAt: null,
  acknowledgedRestrictions: [],
  verifiedRestrictions: [],
  ...over,
});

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
  accountId: "12345678",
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

/** Acknowledged and verified for every pending restriction. */
const settledFor = (providerId: string, over: Partial<AutomationEligibility> = {}) =>
  eligibility({
    acknowledgedRestrictions: keysFor(providerId),
    verifiedRestrictions: keysFor(providerId).map((k) => evidence(k)),
    ...over,
  });

describe("acknowledgement alone cannot lift a restriction", () => {
  const restriction = pendingRestrictions(policyFor("fundednext"))[0];

  it("leaves the restriction unresolved", () => {
    const state = restrictionState(
      restriction,
      eligibility({ acknowledgedRestrictions: [restriction.key] }),
      NOW,
    );
    expect(state.resolved).toBe(false);
    expect(state).toMatchObject({ reason: "restriction-unverified" });
  });

  it("tells the operator what would actually settle it", () => {
    const state = restrictionState(
      restriction,
      eligibility({ acknowledgedRestrictions: [restriction.key] }),
      NOW,
    );
    expect(state.resolved).toBe(false);
    expect(state.resolved === false && state.detail).toContain(restriction.evidenceRequirement);
  });

  it("refuses automation for an account that only acknowledged", () => {
    const acc = account({
      providerId: "fundednext",
      platform: "MT5",
      automationEligibility: eligibility({ acknowledgedRestrictions: keysFor("fundednext") }),
    });
    expect(automationPermitted(acc, SEED_PROVIDERS, NOW)).toMatchObject({
      permitted: false,
      reason: "restriction-unverified",
    });
  });

  it("is not fooled by an empty evidence list", () => {
    const acc = account({
      providerId: "fundednext",
      platform: "MT5",
      automationEligibility: eligibility({
        acknowledgedRestrictions: keysFor("fundednext"),
        verifiedRestrictions: [],
      }),
    });
    expect(automationPermitted(acc, SEED_PROVIDERS, NOW).permitted).toBe(false);
  });

  it("is not fooled by evidence for a different restriction", () => {
    const keys = keysFor("fundednext");
    const acc = account({
      providerId: "fundednext",
      platform: "MT5",
      automationEligibility: eligibility({
        acknowledgedRestrictions: keys,
        // Evidence for the second restriction only. The first is still open.
        verifiedRestrictions: [evidence(keys[1])],
      }),
    });
    expect(automationPermitted(acc, SEED_PROVIDERS, NOW)).toMatchObject({
      permitted: false,
      reason: "restriction-unverified",
    });
  });
});

describe("FundedNext disputed restrictions remain blocking", () => {
  it("keeps all three pending", () => {
    expect(keysFor("fundednext")).toHaveLength(3);
  });

  it("blocks with none verified", () => {
    const acc = account({
      providerId: "fundednext",
      platform: "MT5",
      automationEligibility: eligibility({ acknowledgedRestrictions: keysFor("fundednext") }),
    });
    expect(automationPermitted(acc, SEED_PROVIDERS, NOW).permitted).toBe(false);
  });

  it("still blocks with two of three verified", () => {
    const keys = keysFor("fundednext");
    const acc = account({
      providerId: "fundednext",
      platform: "MT5",
      automationEligibility: eligibility({
        acknowledgedRestrictions: keys,
        verifiedRestrictions: [evidence(keys[0]), evidence(keys[1])],
      }),
    });
    const d = automationPermitted(acc, SEED_PROVIDERS, NOW);
    expect(d.permitted).toBe(false);
    expect(unresolvedRestrictions(policyFor("fundednext"), acc.automationEligibility!, NOW))
      .toHaveLength(1);
  });

  it("does not infer permission from account size", () => {
    // A small account is not thereby permitted. Size is not evidence.
    const acc = account({
      providerId: "fundednext",
      platform: "MT5",
      balance: 6_000,
      equity: 6_000,
      automationEligibility: eligibility({ acknowledgedRestrictions: keysFor("fundednext") }),
    });
    expect(automationPermitted(acc, SEED_PROVIDERS, NOW).permitted).toBe(false);
  });

  it("does not infer permission from the operator's switch", () => {
    const acc = account({
      providerId: "fundednext",
      platform: "MT5",
      automationEnabled: true,
      automationEligibility: eligibility({ acknowledgedRestrictions: keysFor("fundednext") }),
    });
    expect(automationPermitted(acc, SEED_PROVIDERS, NOW).permitted).toBe(false);
  });

  it("keeps the add-on and configuration rules restricted until verified", () => {
    const keys = keysFor("fundednext");
    expect(keys).toContain("ea-addon-confirmed");
    expect(keys).toContain("strategy-identity-required");
    keys.forEach((key) => {
      const r = pendingRestrictions(policyFor("fundednext")).find((x) => x.key === key)!;
      expect(restrictionState(r, eligibility({ acknowledgedRestrictions: keys }), NOW).resolved)
        .toBe(false);
    });
  });

  it("permits only once every restriction carries sound evidence", () => {
    const acc = account({
      providerId: "fundednext",
      platform: "MT5",
      automationEligibility: settledFor("fundednext"),
    });
    expect(automationPermitted(acc, SEED_PROVIDERS, NOW).permitted).toBe(true);
  });
});

describe("Exness: provider REST capability is not account eligibility", () => {
  it("has a REST transport the provider marks automation-capable", () => {
    expect(policyFor("exness").transports?.["exness-rest"]?.automation).toBe(
      "automation-capable",
    );
  });

  it("still refuses an individual account with no evidence", () => {
    // This is the inference the brief forbids: provider-level capability
    // saying nothing about whether THIS account holds API access.
    const acc = account({
      providerId: "exness",
      transport: "exness-rest",
      automationEligibility: eligibility({ acknowledgedRestrictions: keysFor("exness") }),
    });
    expect(automationPermitted(acc, SEED_PROVIDERS, NOW)).toMatchObject({
      permitted: false,
      reason: "restriction-unverified",
    });
  });

  it("keeps the undocumented demo environment as its own restriction", () => {
    const keys = keysFor("exness");
    expect(keys).toContain("paper-trading-only");
    expect(keys).toContain("account-eligibility-review");
  });

  it("blocks when API eligibility is verified but the demo question is not", () => {
    const acc = account({
      providerId: "exness",
      transport: "exness-rest",
      automationEligibility: eligibility({
        acknowledgedRestrictions: keysFor("exness"),
        verifiedRestrictions: [evidence("account-eligibility-review")],
      }),
    });
    expect(automationPermitted(acc, SEED_PROVIDERS, NOW)).toMatchObject({
      permitted: false,
      reason: "restriction-unverified",
    });
  });

  it("keeps the MT5 terminal policy separate from REST", () => {
    const acc = account({
      providerId: "exness",
      transport: "mt5-terminal",
      automationEligibility: settledFor("exness"),
    });
    expect(automationPermitted(acc, SEED_PROVIDERS, NOW)).toMatchObject({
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
    expect(automationPermitted(acc, SEED_PROVIDERS, NOW).permitted).toBe(true);
  });
});

describe("missing, malformed and expired evidence all block", () => {
  const key = keysFor("exness")[0];
  const r = pendingRestrictions(policyFor("exness"))[0];

  const withEvidence = (e: RestrictionEvidence) =>
    restrictionState(r, eligibility({ acknowledgedRestrictions: [key], verifiedRestrictions: [e] }), NOW);

  it("rejects evidence naming nobody", () => {
    expect(withEvidence(evidence(key, { verifiedBy: "" }))).toMatchObject({
      reason: "restriction-evidence-malformed",
    });
    expect(withEvidence(evidence(key, { verifiedBy: "   " }))).toMatchObject({
      reason: "restriction-evidence-malformed",
    });
  });

  it("rejects evidence referencing nothing", () => {
    expect(withEvidence(evidence(key, { evidenceRef: "" }))).toMatchObject({
      reason: "restriction-evidence-malformed",
    });
  });

  it("rejects an unusable check date", () => {
    expect(withEvidence(evidence(key, { verifiedAt: "last week" }))).toMatchObject({
      reason: "restriction-evidence-malformed",
    });
  });

  it("rejects an unusable expiry", () => {
    expect(withEvidence(evidence(key, { expiresAt: "soon" }))).toMatchObject({
      reason: "restriction-evidence-malformed",
    });
  });

  it("rejects an expiry at or before the check date", () => {
    expect(
      withEvidence(
        evidence(key, {
          verifiedAt: new Date(NOW - HOUR).toISOString(),
          expiresAt: new Date(NOW - 2 * HOUR).toISOString(),
        }),
      ),
    ).toMatchObject({ reason: "restriction-evidence-malformed" });
  });

  it("rejects expired evidence", () => {
    expect(
      withEvidence(evidence(key, { expiresAt: new Date(NOW - 1).toISOString() })),
    ).toMatchObject({ reason: "restriction-evidence-expired" });
  });

  it("rejects evidence expiring exactly now", () => {
    expect(
      withEvidence(evidence(key, { expiresAt: new Date(NOW).toISOString() })),
    ).toMatchObject({ reason: "restriction-evidence-expired" });
  });

  it("accepts evidence with a future expiry", () => {
    expect(
      withEvidence(evidence(key, { expiresAt: new Date(NOW + HOUR).toISOString() })).resolved,
    ).toBe(true);
  });

  it("rejects a verified-restrictions list that is not a list", () => {
    const bad = eligibility({
      acknowledgedRestrictions: [key],
      verifiedRestrictions: "all" as unknown as RestrictionEvidence[],
    });
    expect(restrictionState(r, bad, NOW)).toMatchObject({
      reason: "restriction-evidence-malformed",
    });
  });

  it("blocks automation when one account's evidence has expired", () => {
    const keys = keysFor("exness");
    const acc = account({
      providerId: "exness",
      transport: "exness-rest",
      automationEligibility: eligibility({
        acknowledgedRestrictions: keys,
        verifiedRestrictions: keys.map((k, i) =>
          i === 0 ? evidence(k, { expiresAt: new Date(NOW - 1).toISOString() }) : evidence(k),
        ),
      }),
    });
    expect(automationPermitted(acc, SEED_PROVIDERS, NOW)).toMatchObject({
      permitted: false,
      reason: "restriction-evidence-expired",
    });
  });
});

describe("XM remains manual-only whatever the operator records", () => {
  const fullyDocumented = () =>
    account({
      providerId: "xm",
      platform: "MT5",
      automationEnabled: true,
      automationEligibility: settledFor("xm"),
    });

  it("refuses even with the consent restriction verified", () => {
    expect(automationPermitted(fullyDocumented(), SEED_PROVIDERS, NOW)).toMatchObject({
      permitted: false,
      reason: "platform-restricted",
    });
  });

  it("refuses on every supported platform", () => {
    (["MT4", "MT5", "cTrader", "Match-Trader"] as const).forEach((platform) => {
      expect(
        automationPermitted({ ...fullyDocumented(), platform }, SEED_PROVIDERS, NOW),
        platform,
      ).toMatchObject({ permitted: false, reason: "platform-restricted" });
    });
  });

  it("cannot be bypassed by naming a transport", () => {
    // XM declares no transports, so the platform policy governs and selecting
    // a transport changes nothing.
    expect(
      automationPermitted(
        { ...fullyDocumented(), transport: "exness-rest" },
        SEED_PROVIDERS,
        NOW,
      ),
    ).toMatchObject({ permitted: false, reason: "platform-restricted" });
  });

  it("records that consent alone does not change the platform policy", () => {
    const r = pendingRestrictions(policyFor("xm"))[0];
    expect(r.evidenceRequirement).toMatch(/manual-only/i);
  });
});

describe("unknown and unidentifiable things fail closed", () => {
  it("refuses an unknown provider even with everything else in order", () => {
    const acc = account({
      providerId: "not-a-provider",
      automationEligibility: eligibility(),
    });
    expect(automationPermitted(acc, SEED_PROVIDERS, NOW)).toMatchObject({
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
    expect(automationPermitted(acc, SEED_PROVIDERS, NOW)).toMatchObject({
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
    expect(automationPermitted(acc, SEED_PROVIDERS, NOW)).toMatchObject({
      permitted: false,
      reason: "account-unidentified",
    });
  });
});

describe("verified evidence satisfies its own restriction and no other", () => {
  it("resolves exactly the restriction it names", () => {
    const keys = keysFor("fundednext");
    const e = eligibility({
      acknowledgedRestrictions: keys,
      verifiedRestrictions: [evidence(keys[0])],
    });
    const states = pendingRestrictions(policyFor("fundednext")).map((r) =>
      restrictionState(r, e, NOW),
    );
    expect(states[0].resolved).toBe(true);
    expect(states[1].resolved).toBe(false);
    expect(states[2].resolved).toBe(false);
  });

  it("does not let one provider's evidence settle another's restriction", () => {
    // Same RuleKey, different provider. The key matches but the account is an
    // Exness one, and the Exness restrictions are its own.
    const acc = account({
      providerId: "exness",
      transport: "exness-rest",
      automationEligibility: eligibility({
        acknowledgedRestrictions: keysFor("exness"),
        verifiedRestrictions: [evidence("ea-addon-confirmed")],
      }),
    });
    expect(automationPermitted(acc, SEED_PROVIDERS, NOW).permitted).toBe(false);
  });

  it("leaves no unresolved restrictions once all are verified", () => {
    expect(
      unresolvedRestrictions(policyFor("fundednext"), settledFor("fundednext"), NOW),
    ).toHaveLength(0);
  });
});
