import { describe, expect, it } from "vitest";
import { automationLabel, findProvider, platformPolicy, SEED_PROVIDERS } from "./providers";
import { pendingRestrictions } from "./eligibility";
import type { Platform, ProviderPolicy } from "../types";

/**
 * The registry, pinned.
 *
 * This file is a configuration seed, not a statement of fact about any
 * provider — its own header says so. These tests guard the two things that
 * would quietly turn it into one: a provider drifting to automation-capable
 * without anybody verifying it, and a disputed term being written in as
 * though it were settled.
 */

const ALL_PLATFORMS: Platform[] = ["MT4", "MT5", "cTrader", "Match-Trader"];

const byId = (id: string) => SEED_PROVIDERS.find((p) => p.id === id) as ProviderPolicy;

describe("the registry covers the three providers in scope", () => {
  it("holds FundedNext, XM and Exness", () => {
    expect(SEED_PROVIDERS.map((p) => p.id).sort()).toEqual(["exness", "fundednext", "xm"]);
  });

  it("gives every provider a policy for every platform", () => {
    SEED_PROVIDERS.forEach((p) => {
      ALL_PLATFORMS.forEach((platform) => {
        expect(p.platforms[platform], `${p.id} / ${platform}`).toBeDefined();
      });
    });
  });

  it("records which providers are brokers and which is the prop firm", () => {
    expect(byId("fundednext").kind).toBe("prop-firm");
    expect(byId("xm").kind).toBe("broker");
    expect(byId("exness").kind).toBe("broker");
  });

  it("ships no platform policy the operator is recorded as having overridden", () => {
    SEED_PROVIDERS.forEach((p) =>
      ALL_PLATFORMS.forEach((platform) => {
        expect(p.platforms[platform].userOverridden, `${p.id} / ${platform}`).toBe(false);
      }),
    );
  });
});

describe("XM is manual-only, on every platform", () => {
  it("permits automation nowhere", () => {
    ALL_PLATFORMS.forEach((platform) => {
      expect(byId("xm").platforms[platform].automation, platform).toBe("manual-only");
    });
  });

  it("declares no transport that could route around the platform policy", () => {
    expect(byId("xm").transports).toBeUndefined();
  });

  it("carries the written-consent requirement as a pending restriction", () => {
    const pending = pendingRestrictions(byId("xm"));
    expect(pending).toHaveLength(1);
    expect(pending[0].key).toBe("account-eligibility-review");
    expect(pending[0].statement).toMatch(/written consent/i);
  });

  it("points the operator at identifying the contracting entity", () => {
    expect(byId("xm").ruleSourceHint).toMatch(/entity/i);
  });
});

describe("Exness is answered by transport, not by platform", () => {
  it("treats every terminal platform as manual-only in this build", () => {
    ALL_PLATFORMS.forEach((platform) => {
      expect(byId("exness").platforms[platform].automation, platform).toBe("manual-only");
    });
  });

  it("marks only the REST transport as potentially automation-capable", () => {
    const t = byId("exness").transports;
    expect(t?.["exness-rest"]?.automation).toBe("automation-capable");
    expect(t?.["mt5-terminal"]?.automation).toBe("manual-only");
  });

  it("does not claim every Exness account qualifies", () => {
    const pending = pendingRestrictions(byId("exness"));
    expect(pending.map((r) => r.key)).toEqual([
      "account-eligibility-review",
      "paper-trading-only",
    ]);
    expect(pending[0].statement).toMatch(/not documented/i);
  });

  it("keeps the undocumented demo environment as its own restriction", () => {
    // A different question from "may this account use the API": it asks where
    // a first order would land, and the answer is not known.
    const demo = pendingRestrictions(byId("exness")).find(
      (r) => r.key === "paper-trading-only",
    );
    expect(demo?.statement).toMatch(/real money/i);
  });

  it("requires account-level evidence, not provider-level capability", () => {
    const api = pendingRestrictions(byId("exness")).find(
      (r) => r.key === "account-eligibility-review",
    );
    expect(api?.evidenceRequirement).toMatch(/THIS account/);
    expect(api?.evidenceRequirement).toMatch(/not evidence about an individual account/i);
  });
});

describe("FundedNext keeps the restrictive reading pending verification", () => {
  it("carries the size rule as disputed, not as fact", () => {
    const size = pendingRestrictions(byId("fundednext")).find(
      (r) => r.key === "account-eligibility-review",
    );
    expect(size).toBeDefined();
    expect(size?.confidence).toBe("disputed");
  });

  it("states the size rule in prose, without hardcoding a threshold", () => {
    // The brief is explicit: the reported $50,000 figure must not be written
    // in as an established universal fact. It is described as "a stated size
    // threshold" that sources disagree about, and no code compares against it.
    const size = pendingRestrictions(byId("fundednext")).find(
      (r) => r.key === "account-eligibility-review",
    );
    expect(size?.statement).not.toMatch(/50[,.]?000|\$50k/i);
    expect(size?.statement).toMatch(/sources disagree/i);
  });

  it("leaves the seeded account sizes alone", () => {
    // Untouched on purpose: changing them would be asserting the disputed cap.
    expect(byId("fundednext").accountSizes).toEqual([6000, 15000, 25000, 50000, 100000, 200000]);
  });

  it("carries the add-on and configuration rules as pending too", () => {
    const keys = pendingRestrictions(byId("fundednext")).map((r) => r.key);
    expect(keys).toContain("ea-addon-confirmed");
    expect(keys).toContain("strategy-identity-required");
  });
});

describe("nothing ships pre-verified", () => {
  it("has no restriction whose confidence is already verified", () => {
    SEED_PROVIDERS.forEach((p) =>
      (p.restrictions ?? []).forEach((r) => {
        expect(r.confidence, `${p.id} / ${r.key}`).not.toBe("verified");
      }),
    );
  });

  it("says what would settle every restriction", () => {
    SEED_PROVIDERS.forEach((p) =>
      (p.restrictions ?? []).forEach((r) => {
        expect(r.evidenceRequirement.trim(), `${p.id} / ${r.key}`).not.toBe("");
      }),
    );
  });

  it("has every restriction apply while unverified", () => {
    SEED_PROVIDERS.forEach((p) =>
      (p.restrictions ?? []).forEach((r) => {
        expect(r.appliesWhileUnverified, `${p.id} / ${r.key}`).toBe(true);
      }),
    );
  });
});

describe("lookup helpers still behave", () => {
  it("finds nothing for an unknown id", () => {
    expect(findProvider(SEED_PROVIDERS, "nope")).toBeUndefined();
    expect(findProvider(SEED_PROVIDERS, null)).toBeUndefined();
    expect(findProvider(SEED_PROVIDERS, undefined)).toBeUndefined();
  });

  it("reads a platform policy through the provider", () => {
    expect(platformPolicy(byId("xm"), "MT5")?.automation).toBe("manual-only");
    expect(platformPolicy(undefined, "MT5")).toBeUndefined();
  });

  it("labels a missing policy without implying permission", () => {
    expect(automationLabel(undefined)).toBe("No provider policy recorded");
  });
});
