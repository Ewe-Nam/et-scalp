/**
 * Schema versioning and the pure state migration. (Master 04B §6, Phase A4.)
 *
 * One key holds everything — `storage.get<DeskData>("state")` — so a bad
 * migration loses accounts, strategies, positions, closed trades, journal
 * references, risk overrides and account bindings together. §6.1 of the
 * specification says so in as many words, and it is the reason this file
 * exists separately from the Durable Object.
 *
 * **Everything here is pure.** No storage, no clock, no network, no `this`.
 * That is requirement §6.3.3 and it is not a style preference: a migration
 * that reads the clock cannot be replayed against a captured blob, and a
 * migration that cannot be replayed cannot be proven not to lose data. Every
 * timestamp the migration needs is taken from the blob being migrated.
 *
 * The Durable Object half — backup, verification, atomicity, retention and
 * rollback — lives in `src/lib/desk/backup.ts` and `src/lib/desk/bot.ts`.
 */

import type { StrategyAssignment } from "../strategy/assignment";
import type { AccountLoopState, DeskData } from "./types";

/**
 * The shape this build writes.
 *
 * 1 — everything up to and including Master 04E (A3). No `accountLoops`.
 * 2 — Phase A4: per-account loop state.
 */
export const SCHEMA_VERSION = 2;

/**
 * Which version a stored blob is in.
 *
 * Absent means 1, per §6.3.1. Read from the field and nowhere else: A4 §7
 * forbids inferring a version from the presence of arbitrary fields, because
 * a blob that a half-finished write left holding `accountLoops` without a
 * version is precisely the case that must still be recognised as v1 and
 * migrated properly.
 */
export function versionOf(data: DeskData): number {
  const v = data.schemaVersion;
  return typeof v === "number" && Number.isInteger(v) && v >= 1 ? v : 1;
}

export type MigrateFailure =
  /** `from`/`to` is not a path this build knows how to walk. */
  | "unsupported-path"
  /** A downgrade. Rollback restores a backup; it does not run migrate. */
  | "downgrade-unsupported"
  /** The blob is not shaped like a desk at all. */
  | "malformed-state"
  /** The migrated result failed its own structural checks. */
  | "validation-failed";

export type MigrateResult =
  | { ok: true; data: DeskData }
  | { ok: false; reason: MigrateFailure; detail: string };

/* --------------------------------------------------------- preservation */

/**
 * The counts §6.3.7 requires compared before the migrated state is written.
 *
 * Deliberately a small, cheap, total summary rather than a deep structural
 * diff. The purpose is to catch a migration that dropped a collection — the
 * failure that actually loses an operator's work — and to do it cheaply
 * enough that it runs on every migration rather than being skipped.
 */
export interface PreservationCounts {
  accounts: number;
  strategies: number;
  positions: number;
  closedTrades: number;
  overrideKeys: number;
  assignments: number;
  alerts: number;
  rules: number;
  providers: number;
}

export function countsOf(data: DeskData): PreservationCounts {
  return {
    accounts: data.accounts?.length ?? 0,
    strategies: data.strategies?.length ?? 0,
    positions: data.positions?.length ?? 0,
    closedTrades: data.closedTrades?.length ?? 0,
    overrideKeys: Object.keys(data.overrides ?? {}).length,
    assignments: data.assignments?.length ?? 0,
    alerts: data.alerts?.length ?? 0,
    rules: data.rules?.length ?? 0,
    providers: data.providers?.length ?? 0,
  };
}

/** The first count that differs, named, or null when every one matches. */
export function countsMatch(a: PreservationCounts, b: PreservationCounts): string | null {
  for (const key of Object.keys(a) as (keyof PreservationCounts)[]) {
    if (a[key] !== b[key]) return `${key}: ${a[key]} before, ${b[key]} after`;
  }
  return null;
}

/* ------------------------------------------------------------ validation */

/** Is this value shaped enough like a desk to migrate at all? */
export function looksLikeDesk(data: unknown): data is DeskData {
  if (typeof data !== "object" || data === null) return false;
  const d = data as Partial<DeskData>;
  return (
    Array.isArray(d.accounts) &&
    Array.isArray(d.strategies) &&
    Array.isArray(d.positions) &&
    Array.isArray(d.closedTrades) &&
    typeof d.overrides === "object" &&
    d.overrides !== null &&
    typeof d.defaults === "object" &&
    d.defaults !== null
  );
}

/**
 * Structural checks on a migrated v2 blob, per §8 items 3, 4 and 5.
 *
 * Returns the first problem found, or null. Each check is one of the
 * account-state invariants of A4 §3, in the order they are listed there.
 */
export function validateV2(data: DeskData): string | null {
  if (versionOf(data) !== 2) return "schemaVersion is not 2";

  const loops = data.accountLoops;
  if (loops === undefined || loops === null || typeof loops !== "object") {
    return "accountLoops is missing";
  }

  const ids = new Set<string>();
  for (const account of data.accounts) {
    if (ids.has(account.id)) return `duplicate account id ${account.id}`;
    ids.add(account.id);
    const loop = loops[account.id];
    if (!loop) return `account ${account.id} has no loop`;
    if (loop.accountId !== account.id) {
      return `loop under key ${account.id} claims accountId ${loop.accountId}`;
    }
  }

  // "Unknown account IDs in the loop map must not be treated as valid
  // accounts." They are unreachable through the accessors either way, but a
  // migration that produced one has a bug, and this is where it is caught.
  for (const key of Object.keys(loops)) {
    if (!ids.has(key)) return `loop ${key} has no account`;
  }

  // Every assignment id a loop carries must name a real assignment, on that
  // same account. A dangling id is a fabricated assignment by another name.
  const assignments = data.assignments ?? [];
  const byId = new Map(assignments.map((a) => [a.id, a] as const));
  for (const account of data.accounts) {
    const loop = loops[account.id];
    for (const id of loop.assignmentIds) {
      const found = byId.get(id);
      if (!found) return `loop ${account.id} names unknown assignment ${id}`;
      if (found.accountId !== account.id) {
        return `loop ${account.id} names assignment ${id} belonging to ${found.accountId}`;
      }
    }
  }

  // An assignment pointing at an account or strategy that does not exist
  // cannot route anything, and must not survive a migration unnoticed.
  const strategyIds = new Set(data.strategies.map((s) => s.id));
  for (const a of assignments) {
    if (!ids.has(a.accountId)) return `assignment ${a.id} names unknown account ${a.accountId}`;
    if (!strategyIds.has(a.strategyId)) {
      return `assignment ${a.id} names unknown strategy ${a.strategyId}`;
    }
  }

  return null;
}

/* ------------------------------------------------------- loop derivation */

/**
 * Which account, if any, the old singular loop was actually operating.
 *
 * A4 §7: *"The account that the old loop was actually operating may inherit
 * the prior running state if that can be established unambiguously."*
 *
 * Before A4 both entry paths resolved to `selectedAccountId` — the generator
 * passed it to `accountGate`, and the proposal path used it with
 * `allowAnyEligibleAccount: false`, which has no fallback. So the selected
 * account *is* the unambiguous answer, but only when it names exactly one
 * real account. When it names none — an empty string, a deleted account, a
 * blob written by hand — there is no account to attribute the running state
 * to, and §7 says to pause rather than guess.
 */
export function inheritingAccount(data: DeskData): string | null {
  if (data.botState !== "Running") return null;
  const selected = data.selectedAccountId;
  if (typeof selected !== "string" || selected === "") return null;
  const matches = data.accounts.filter((a) => a.id === selected);
  return matches.length === 1 ? selected : null;
}

/**
 * Build the loop map for a v1 desk.
 *
 * Conservative throughout, which here means: paused unless there is a
 * specific, checkable reason to be running.
 *
 * `dailyAnchor` is taken from `data.dataEpoch`, the desk's own existing
 * wall-clock anchor, because this function may not read a clock. Nothing in
 * A4 consults the value — Master 04B §11 (Phase A6) defines the UTC reset
 * semantics, and A4 §7 says explicitly to leave them there. Carrying the
 * desk's own epoch keeps the field deterministic and replayable, and makes
 * no claim about when any account's day started.
 */
export function loopsForV1(data: DeskData): Record<string, AccountLoopState> {
  const inherits = inheritingAccount(data);
  const assignments: StrategyAssignment[] = data.assignments ?? [];

  const loops: Record<string, AccountLoopState> = {};
  for (const account of data.accounts) {
    // Real assignment records only. A legacy account reached through
    // `StrategyProfile.accountIds` gets an empty list and is resolved at
    // routing time through the legacy compatibility path; Master 04E §3.4
    // forbids manufacturing an assignment id for it here.
    const ids = assignments
      .filter((a) => a.accountId === account.id)
      .map((a) => a.id)
      .sort();

    loops[account.id] = {
      accountId: account.id,
      botState: account.id === inherits ? "Running" : "Paused",
      assignmentIds: ids,
      connection: account.status,
      // Desk-wide, because v1 has nothing per-account. Honest rather than
      // invented: every account starts from the last time the desk as a
      // whole was known to be alive.
      lastHeartbeat: data.lastHeartbeat,
      // v1 records no per-account halt, so there is none to carry. An
      // account whose limits still bind is halted again on its next tick,
      // by the same check that halted it before.
      halt: null,
      dailyAnchor: data.dataEpoch,
    };
  }
  return loops;
}

/* --------------------------------------------------------------- migrate */

/**
 * Move a desk blob from one schema version to another. Pure.
 *
 * Idempotent by construction: `from === to` returns the input untouched, and
 * the Durable Object decides whether to call this at all by reading
 * `schemaVersion`. Running a completed migration again is therefore a no-op
 * at both levels — §6.3.4.
 *
 * Unknown fields survive because the new blob is built by spreading the old
 * one. A4 §7 forbids silently dropping unrecognised state, and the way not
 * to drop a field you have never heard of is not to enumerate the ones you
 * have.
 */
export function migrate(data: DeskData, from: number, to: number): MigrateResult {
  if (from === to) return { ok: true, data };
  if (to < from) {
    return {
      ok: false,
      reason: "downgrade-unsupported",
      detail:
        `No downgrade from ${from} to ${to}. Returning to an earlier schema ` +
        "restores a verified backup; it does not run a migration backwards.",
    };
  }
  if (!looksLikeDesk(data)) {
    return { ok: false, reason: "malformed-state", detail: "stored state is not shaped like a desk" };
  }
  if (from !== 1 || to !== 2) {
    return {
      ok: false,
      reason: "unsupported-path",
      detail: `this build migrates 1 to 2, not ${from} to ${to}`,
    };
  }

  const migrated: DeskData = {
    ...data,
    schemaVersion: 2,
    accountLoops: loopsForV1(data),
  };

  const problem = validateV2(migrated);
  if (problem !== null) return { ok: false, reason: "validation-failed", detail: problem };

  const lost = countsMatch(countsOf(data), countsOf(migrated));
  if (lost !== null) return { ok: false, reason: "validation-failed", detail: `count changed — ${lost}` };

  return { ok: true, data: migrated };
}
