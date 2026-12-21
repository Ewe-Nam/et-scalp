/**
 * Verifying stored assignment fingerprints when the desk loads.
 * (Master 04F §6, Phase A4.)
 *
 * A3 computed fingerprints server-side on every write and checked them there,
 * which closed the "a client chose its own hash" hole. It left one open, and
 * the A3 report recorded it as deferred: a fingerprint already in storage was
 * never re-checked. A blob edited underneath the Durable Object — by a
 * restored backup, a console write, a bug in some future migration — would be
 * believed until the next write to that assignment, which might never come.
 *
 * This file closes that. The shape is forced by two facts that pull against
 * each other:
 *
 *  - hashing is **asynchronous** (`crypto.subtle.digest`), and
 *  - the reducer is **synchronous**, because `mutateDesk` holds the Durable
 *    Object's input gate open across the whole decision and an `await` in the
 *    middle would reopen it.
 *
 * So verification is split in two, exactly as A3 split fingerprint
 * computation: `verifyStoredAssignments` runs outside the gate and produces
 * verdicts, and `applyFingerprintBlocks` applies them inside it.
 *
 * **The stale-verdict problem, and why it cannot bite.** Between the verdict
 * being computed and being applied, an operator may have rewritten that
 * assignment — with a new configuration and a new, server-computed, valid
 * fingerprint. Applying the old verdict would block a perfectly good
 * assignment, which A4 §6 names directly: verification *"must not race with
 * an assignment write or overwrite a newer valid assignment with a stale
 * verification result."*
 *
 * Every verdict therefore carries **the exact fingerprint string it was a
 * verdict about**, and `applyFingerprintBlocks` discards any verdict whose
 * fingerprint is no longer the one on the assignment. A rewritten assignment
 * simply has no applicable verdict and is left alone — it was verified by the
 * write path on the way in. The guarantee is structural: there is no ordering
 * of events in which a stale verdict can be applied, because a stale verdict
 * does not match.
 */

import type { AssignmentBlock, FingerprintVerdict, StrategyAssignment } from "./assignment";
import { verifyFingerprint } from "./assignment";

/** One verdict, tied to the exact fingerprint it judged. */
export interface FingerprintCheck {
  assignmentId: string;
  /** The stored `configFingerprint` this verdict is about. */
  configFingerprint: string;
  verdict: FingerprintVerdict;
}

/** The blocks this verification owns. Nothing else is added or cleared. */
const OWNED: readonly AssignmentBlock[] = [
  "config-malformed",
  "fingerprint-mismatch",
  "fingerprint-version",
];

/** The block a verdict implies, or null when the assignment is sound. */
export function blockFor(verdict: FingerprintVerdict): AssignmentBlock | null {
  switch (verdict) {
    case "valid":
      return null;
    case "mismatch":
      return "fingerprint-mismatch";
    case "version":
      return "fingerprint-version";
    case "malformed":
      return "config-malformed";
  }
}

/**
 * Recompute and compare every stored assignment's fingerprint.
 *
 * Asynchronous, and deliberately outside any gate: it reads nothing from
 * storage and writes nothing, so holding the desk shut across a few hashes
 * would buy nothing. Called once when a Durable Object instance first loads
 * its state — not on every tick, which A4 §6 forbids, and which would hash
 * every assignment on the desk every 2.5 seconds for no new information.
 *
 * Writes do not need to come back through here: the write path already
 * computes the fingerprint server-side from the configuration it is about to
 * store, so an assignment that has just been written is verified by
 * construction.
 */
export async function verifyStoredAssignments(
  assignments: readonly StrategyAssignment[],
): Promise<FingerprintCheck[]> {
  const checks: FingerprintCheck[] = [];
  for (const a of assignments) {
    const verdict = await verifyFingerprint(a.config, a.configFingerprint);
    checks.push({ assignmentId: a.id, configFingerprint: a.configFingerprint, verdict });
  }
  return checks;
}

/**
 * Apply verdicts to assignments. Synchronous, so the reducer can call it.
 *
 * Three rules, each of them a requirement of A4 §6:
 *
 *  - **Only blocks change.** The configuration is never touched and the
 *    fingerprint is never rewritten. A mismatch means somebody edited one of
 *    the two without the other; silently making them agree would destroy the
 *    only evidence that it happened.
 *  - **Only this function's own blocks change.** `duplicate-config` and
 *    `assignment-disabled` are decided elsewhere and are left exactly as
 *    they were. Recomputing them from here would clear a fault this
 *    function never checked.
 *  - **A verdict about a fingerprint that is no longer stored is ignored.**
 *    See the note at the top of this file.
 */
export function applyFingerprintBlocks(
  assignments: readonly StrategyAssignment[],
  checks: readonly FingerprintCheck[],
  now: number,
): StrategyAssignment[] {
  const byId = new Map(checks.map((c) => [c.assignmentId, c] as const));

  return assignments.map((a) => {
    const check = byId.get(a.id);
    // No verdict, or a verdict about a fingerprint this assignment no longer
    // carries: it has been rewritten since, and the write path verified it.
    if (!check || check.configFingerprint !== a.configFingerprint) return a;

    const wanted = blockFor(check.verdict);
    const kept = a.compliance.blocks.filter((b) => !OWNED.includes(b));
    const next: AssignmentBlock[] = wanted === null ? kept : [...kept, wanted];

    const same =
      next.length === a.compliance.blocks.length &&
      next.every((b) => a.compliance.blocks.includes(b));
    if (same) return a;

    return { ...a, compliance: { blocks: next, evaluatedAt: new Date(now).toISOString() } };
  });
}

/**
 * A one-line diagnosis per failed assignment, for the operator.
 *
 * A4 §6: *"Preserve enough diagnostic information for an operator to
 * understand the problem."* The three failures mean genuinely different
 * things and send an operator to different places, so they are not collapsed
 * into "invalid".
 */
export function describeCheck(check: FingerprintCheck): string | null {
  switch (check.verdict) {
    case "valid":
      return null;
    case "mismatch":
      return (
        `Assignment ${check.assignmentId}: the stored configuration does not hash to its ` +
        "stored fingerprint. The configuration or the fingerprint was changed outside the " +
        "desk. New entries are refused for this assignment until it is re-saved."
      );
    case "version":
      return (
        `Assignment ${check.assignmentId}: the stored fingerprint was produced by a different ` +
        "fingerprint algorithm version. Re-save the assignment to recompute it."
      );
    case "malformed":
      return (
        `Assignment ${check.assignmentId}: the stored configuration is not valid and cannot be ` +
        "hashed at all. New entries are refused for this assignment until it is corrected."
      );
  }
}
