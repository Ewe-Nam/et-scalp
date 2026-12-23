/**
 * Master 04F — Phase A4 §6: verifying stored fingerprints when the desk
 * loads.
 *
 * Closes the gap the A3 report recorded as deferred — a stored fingerprint
 * believed until the next write. The adversary these tests assume is not a
 * user but an edited blob: a restored backup, a console write, a future
 * migration with a bug in it.
 */

import { describe, expect, it } from "vitest";
import {
  applyFingerprintBlocks,
  blockFor,
  describeCheck,
  verifyStoredAssignments,
  type FingerprintCheck,
} from "./verify";
import { assignmentUsable } from "./assignments-view";
import {
  cloneConfig,
  fingerprintConfig,
  FINGERPRINT_VERSION,
  type StrategyAssignment,
  type StrategyAssignmentConfig,
} from "./assignment";
import { A4_AT, A4_NOW, CONFIG, assignmentFixture } from "../desk/a4-fixtures";

const sound = async (over: Partial<StrategyAssignment> = {}): Promise<StrategyAssignment> => {
  const config = cloneConfig((over.config ?? CONFIG) as StrategyAssignmentConfig);
  const fingerprint = await fingerprintConfig(config);
  if (fingerprint === null) throw new Error("fixture config would not hash");
  return assignmentFixture({ ...over, config, configFingerprint: fingerprint });
};

const verdictFor = async (a: StrategyAssignment) => (await verifyStoredAssignments([a]))[0].verdict;

/* ============================================================== verdicts */

describe("recomputing a stored fingerprint", () => {
  it("accepts an assignment whose configuration still hashes to its fingerprint", async () => {
    expect(await verdictFor(await sound())).toBe("valid");
  });

  it("catches a configuration edited underneath a stored fingerprint", async () => {
    const a = await sound();
    const tampered = { ...a, config: { ...a.config, spreadLimitPoints: 999 } };
    expect(await verdictFor(tampered)).toBe("mismatch");
  });

  it("catches a fingerprint edited underneath an untouched configuration", async () => {
    const a = await sound();
    expect(await verdictFor({ ...a, configFingerprint: `${FINGERPRINT_VERSION}:0000` })).toBe(
      "mismatch",
    );
  });

  it("catches a fingerprint produced by a different algorithm version", async () => {
    const a = await sound();
    const older = `a0:${a.configFingerprint.split(":")[1]}`;
    expect(await verdictFor({ ...a, configFingerprint: older })).toBe("version");
  });

  it("calls an assignment saved before news was removed old, not malformed or valid", async () => {
    const a = await sound();
    const old = {
      ...a,
      config: { ...a.config, newsBlackout: true },
      configFingerprint: `a3.1:${a.configFingerprint.split(":")[1]}`,
    };
    expect(await verdictFor(old)).toBe("version");
    // Restamping it by hand does not help: the retired field is still in it.
    expect(await verdictFor({ ...old, configFingerprint: a.configFingerprint })).toBe("malformed");
    // Copied for saving, the field is gone and it can be stamped again.
    expect(await fingerprintConfig(cloneConfig(old.config))).toBe(a.configFingerprint);
  });

  it("catches a configuration that cannot be hashed at all", async () => {
    const a = await sound();
    const broken = {
      ...a,
      config: { ...a.config, sessions: undefined },
    } as unknown as StrategyAssignment;
    expect(await verdictFor(broken)).toBe("malformed");
  });

  it("never rewrites a stored fingerprint to match a modified configuration", async () => {
    /**
     * A4 §6 names this twice: *"never silently rewrite a stored fingerprint
     * to match a modified configuration"*, and *"never generate a
     * replacement fingerprint during load."* The mismatch is the only
     * evidence that somebody edited one side without the other, and making
     * the two agree would destroy it.
     */
    const a = await sound();
    const tampered = { ...a, config: { ...a.config, cooldownSeconds: 4242 } };
    const checks = await verifyStoredAssignments([tampered]);
    const [after] = applyFingerprintBlocks([tampered], checks, A4_NOW);

    expect(after.configFingerprint).toBe(a.configFingerprint);
    expect(after.config).toEqual(tampered.config);
  });

  it("judges every assignment, not just the first", async () => {
    const ok = await sound({ id: "asg-1" });
    const bad = { ...(await sound({ id: "asg-2" })), configFingerprint: `${FINGERPRINT_VERSION}:dead` };
    const checks = await verifyStoredAssignments([ok, bad]);
    expect(checks.map((c) => c.verdict)).toEqual(["valid", "mismatch"]);
  });

  it("reports nothing for an empty desk", async () => {
    expect(await verifyStoredAssignments([])).toEqual([]);
  });

  it("the current version string is a3.2, since news blackout was removed", () => {
    expect(FINGERPRINT_VERSION).toBe("a3.2");
  });
});

/* ================================================== applying the verdicts */

describe("what a failed verdict does to an assignment", () => {
  const applied = async (a: StrategyAssignment) =>
    applyFingerprintBlocks([a], await verifyStoredAssignments([a]), A4_NOW)[0];

  it("blocks a mismatched assignment from taking new entries", async () => {
    const a = { ...(await sound()), configFingerprint: `${FINGERPRINT_VERSION}:dead` };
    const after = await applied(a);
    expect(after.compliance.blocks).toContain("fingerprint-mismatch");
    expect(assignmentUsable(after)).toBe(false);
  });

  it("blocks a malformed configuration", async () => {
    const base = await sound();
    const a = { ...base, config: { ...base.config, symbols: 7 } } as unknown as StrategyAssignment;
    const after = await applied(a);
    expect(after.compliance.blocks).toContain("config-malformed");
    expect(assignmentUsable(after)).toBe(false);
  });

  it("leaves a sound assignment entirely alone, same object and all", async () => {
    const a = await sound();
    expect(await applied(a)).toBe(a);
  });

  it("does not turn a mismatch into a valid assignment", async () => {
    for (const verdict of ["mismatch", "version", "malformed"] as const) {
      const a = await sound();
      const check: FingerprintCheck = {
        assignmentId: a.id,
        configFingerprint: a.configFingerprint,
        verdict,
      };
      const [after] = applyFingerprintBlocks([a], [check], A4_NOW);
      expect(assignmentUsable(after)).toBe(false);
      expect(after.compliance.blocks).toContain(blockFor(verdict));
    }
  });

  it("clears its own block once the assignment verifies again", async () => {
    const a = await sound({
      compliance: { blocks: ["fingerprint-mismatch"], evaluatedAt: A4_AT },
    });
    const after = await applied(a);
    expect(after.compliance.blocks).not.toContain("fingerprint-mismatch");
    expect(assignmentUsable(after)).toBe(true);
  });

  it("never clears a block it did not set", async () => {
    /**
     * `duplicate-config` and `assignment-disabled` are decided elsewhere.
     * Clearing them from here would lift a restriction this function never
     * checked — which is how a fail-open bug gets written.
     */
    const a = await sound({
      compliance: { blocks: ["duplicate-config", "assignment-disabled"], evaluatedAt: A4_AT },
    });
    const after = await applied(a);
    expect(after.compliance.blocks).toContain("duplicate-config");
    expect(after.compliance.blocks).toContain("assignment-disabled");
    expect(assignmentUsable(after)).toBe(false);
  });

  it("keeps other blocks while adding its own", async () => {
    const a = {
      ...(await sound({ compliance: { blocks: ["duplicate-config"], evaluatedAt: A4_AT } })),
      configFingerprint: `${FINGERPRINT_VERSION}:dead`,
    };
    const after = await applied(a);
    expect(after.compliance.blocks).toEqual(
      expect.arrayContaining(["duplicate-config", "fingerprint-mismatch"]),
    );
  });
});

/* ============================================================ the race */

describe("a verdict cannot be applied to an assignment it was not about", () => {
  it("ignores a verdict about a fingerprint the assignment no longer carries", async () => {
    /**
     * A4 §6: verification *"must not race with an assignment write or
     * overwrite a newer valid assignment with a stale verification
     * result."*
     *
     * The scenario: the hashes are computed, an operator rewrites the
     * assignment with a new configuration and a fresh server-computed
     * fingerprint, and only then do the verdicts come back. The old verdict
     * is about a configuration that no longer exists. It must not land.
     */
    const old = { ...(await sound()), configFingerprint: `${FINGERPRINT_VERSION}:stale` };
    const checks = await verifyStoredAssignments([old]);
    expect(checks[0].verdict).toBe("mismatch");

    // Meanwhile, the operator saved a new configuration. Same assignment id.
    const rewritten = await sound({ config: { ...CONFIG, entrySensitivity: 3 } });
    const [after] = applyFingerprintBlocks([rewritten], checks, A4_NOW);

    expect(after).toBe(rewritten);
    expect(after.compliance.blocks).not.toContain("fingerprint-mismatch");
    expect(assignmentUsable(after)).toBe(true);
  });

  it("ignores a verdict for an assignment id that is no longer stored", async () => {
    const a = await sound({ id: "asg-1" });
    const ghost: FingerprintCheck = {
      assignmentId: "asg-deleted",
      configFingerprint: `${FINGERPRINT_VERSION}:dead`,
      verdict: "mismatch",
    };
    expect(applyFingerprintBlocks([a], [ghost], A4_NOW)[0]).toBe(a);
  });

  it("applies a verdict only when the fingerprint matches exactly", async () => {
    const a = await sound();
    const nearly: FingerprintCheck = {
      assignmentId: a.id,
      configFingerprint: `${a.configFingerprint}x`,
      verdict: "mismatch",
    };
    expect(applyFingerprintBlocks([a], [nearly], A4_NOW)[0]).toBe(a);
  });
});

/* ======================================================== the diagnostics */

describe("operator diagnostics", () => {
  it("says something different for each kind of failure", async () => {
    const said = new Set<string>();
    for (const verdict of ["mismatch", "version", "malformed"] as const) {
      const text = describeCheck({ assignmentId: "asg-1", configFingerprint: "f", verdict });
      expect(text).toBeTruthy();
      said.add(text!);
    }
    expect(said.size).toBe(3);
  });

  it("says nothing about an assignment that verified", () => {
    expect(describeCheck({ assignmentId: "asg-1", configFingerprint: "f", verdict: "valid" }))
      .toBeNull();
  });

  it("names the assignment, so an operator knows which one to fix", () => {
    const text = describeCheck({ assignmentId: "asg-7", configFingerprint: "f", verdict: "mismatch" });
    expect(text).toContain("asg-7");
  });
});
